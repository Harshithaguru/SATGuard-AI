import crypto from 'crypto';
import {
  FLEET_ID,
  SATELLITE_PROFILES,
  type FaultType,
  type LogSeverity,
  type OperationalLogEntry,
  type OrbitalPhase,
  type SatelliteState,
  type SatelliteStatus,
  type SubsystemType,
  type TelemetryPoint,
} from '../src/types/orbital.ts';

interface InternalSatellite {
  id: string;
  name: string;
  orbit_type: 'LEO' | 'GEO' | 'MEO' | 'SSO';
  altitude_km: number;
  inclination_deg: number;
  base_latency_ms: number;
  base_uptime_pct: number;
  mission_role: string;
  fuel_level_pct: number;
  phase_offset: number;
  drift_vib_g: number; // Subtle baseline wear trend for predictive maintenance demo
  active_fault: FaultType;
  fault_intensity: number; // 0..1 ramps up on fault, down on recovery
  recovering: boolean;
  status: SatelliteStatus;
  health_score: number;
  last_contact: string;
  history: TelemetryPoint[];
}

const MAX_HISTORY_POINTS = 50;
const MAX_LOGS = 200;

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function round(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

export class TelemetryEngine {
  private satellites: Map<string, InternalSatellite> = new Map();
  private logs: OperationalLogEntry[] = [];
  private tickCount = 0;

  constructor() {
    this.seedInitialFleet();
  }

  private seedInitialFleet() {
    const fuelBySat: Record<string, number> = {
      'SAT-ALPHA-01': 84.6,
      'SAT-BETA-04': 91.2,
      'SAT-GAMMA-07': 76.4,
    };
    const phaseBySat: Record<string, number> = {
      'SAT-ALPHA-01': 0.4,
      'SAT-BETA-04': 2.1,
      'SAT-GAMMA-07': 4.3,
    };

    const now = Date.now();
    for (const profile of Object.values(SATELLITE_PROFILES)) {
      const sat: InternalSatellite = {
        id: profile.id,
        name: profile.name,
        orbit_type: profile.orbit_type,
        altitude_km: profile.altitude_km,
        inclination_deg: profile.inclination_deg,
        base_latency_ms: profile.base_latency_ms,
        base_uptime_pct: profile.base_uptime_pct,
        mission_role: profile.mission_role,
        fuel_level_pct: fuelBySat[profile.id] ?? 82.0,
        phase_offset: phaseBySat[profile.id] ?? 1.0,
        drift_vib_g: 0,
        active_fault: 'NONE',
        fault_intensity: 0,
        recovering: false,
        status: 'NOMINAL',
        health_score: 97.5,
        last_contact: new Date(now).toISOString(),
        history: [],
      };

      // Pre-populate 36 realistic historical frames spaced 1.5s apart
      for (let i = 36; i >= 1; i--) {
        const ts = new Date(now - i * 1500).toISOString();
        if (sat.id === 'SAT-ALPHA-01') {
          // Subtle early-warning bearing wear trend so Predictive Maintenance shows a real slope
          sat.drift_vib_g = (36 - i) * 0.0008;
        }
        const pt = this.computePoint(sat, this.tickCount - i, ts);
        sat.history.push(pt);
      }

      this.satellites.set(sat.id, sat);
    }

    const startupLogs: Array<[string, SubsystemType, LogSeverity, string, number]> = [
      ['SAT-ALPHA-01', 'SYSTEM', 'INFO', '[SIMULATED] LEO Pass #1482 acquisition of signal confirmed via Svalbard Ground Station.', 65000],
      ['SAT-ALPHA-01', 'POWER', 'INFO', '[SIMULATED] Optical payload EPS bus balanced at nominal 28.0 V (26.5–29.4 V range).', 48000],
      ['SAT-ALPHA-01', 'ADCS', 'WARN', '[SIMULATED] Gradual RW-2 micro-vibration trend flagged for predictive bearing watch.', 36000],
      ['SAT-BETA-04', 'COMMS', 'INFO', '[SIMULATED] Ka-band transponder link margin locked at 23.4 dB (18–28 dB nominal).', 28000],
      ['SAT-GAMMA-07', 'PAYLOAD', 'INFO', '[SIMULATED] SAR maritime transmit power draw nominal at 1.48 kW (1.2–1.8 kW).', 18000],
      ['SAT-BETA-04', 'THERMAL', 'INFO', '[SIMULATED] GEO radiator louver array stabilized within -120°C to +85°C envelope.', 9000],
    ];

    for (const [satId, subsystem, severity, message, agoMs] of startupLogs) {
      this.logs.unshift({
        id: createId('log'),
        satellite_id: satId,
        timestamp: new Date(now - agoMs).toISOString(),
        subsystem,
        severity,
        message,
        source: 'live',
      });
    }
  }

  private computeOrbitalPhase(sat: InternalSatellite, step: number): OrbitalPhase {
    if (sat.id === 'SAT-BETA-04') {
      // GEO satellites remain sunlit >90% of the time with rare eclipse windows
      return Math.sin((step + 12) * 0.04) < -0.82 ? 'ECLIPSE' : 'SUNLIT';
    }
    if (sat.id === 'SAT-GAMMA-07') {
      // Sun-synchronous orbit spends most of the pass in sunlight
      return Math.sin((step + 6) * 0.08) < -0.45 ? 'ECLIPSE' : 'SUNLIT';
    }
    // SAT-ALPHA-01 (LEO ~550 km): cycles cleanly between Sunlit and Eclipse (~35% eclipse)
    return Math.sin((step + 18) * 0.11) < 0.0 ? 'ECLIPSE' : 'SUNLIT';
  }

  private computePoint(sat: InternalSatellite, step: number, timestamp: string): TelemetryPoint {
    const profile = SATELLITE_PROFILES[sat.id] ?? SATELLITE_PROFILES['SAT-ALPHA-01'];
    const t = step * 0.2 + sat.phase_offset;
    const orbitalPhase = this.computeOrbitalPhase(sat, step);

    const midVolt = (profile.battery_v_min + profile.battery_v_max) / 2;
    const spanVolt = (profile.battery_v_max - profile.battery_v_min) * 0.26;
    const phaseVoltOffset = orbitalPhase === 'ECLIPSE' ? -0.35 : 0.25;
    let batteryVoltage = midVolt + phaseVoltOffset + Math.sin(t * 0.5) * spanVolt + rand(-0.12, 0.12);

    const midTemp = (profile.solar_temp_min_c + profile.solar_temp_max_c) / 2;
    const spanTemp = (profile.solar_temp_max_c - profile.solar_temp_min_c) * 0.22;
    let solarArrayTemp = midTemp + Math.sin(t * 0.35) * spanTemp + rand(-1.2, 1.2);

    let reactionWheelRpm = 3100 + Math.cos(t * 0.45) * 380 + rand(-55, 55);
    const vibBase = sat.id === 'SAT-BETA-04' ? 0.042 : sat.id === 'SAT-GAMMA-07' ? 0.078 : 0.068;
    let wheelVibrationG = vibBase + Math.sin(t * 0.55) * 0.012 + sat.drift_vib_g + rand(-0.004, 0.004);

    let signalStrengthDbm = -76 + Math.sin(t * 0.4) * 4.5 + rand(-1.1, 1.1);
    const midLink =
      profile.link_metric_unit === 'dB'
        ? (profile.link_metric_min + profile.link_metric_max) / 2
        : 18.2;
    const spanLink =
      profile.link_metric_unit === 'dB'
        ? (profile.link_metric_max - profile.link_metric_min) * 0.24
        : 2.0;
    let linkMarginDb = midLink + Math.sin(t * 0.42) * spanLink + rand(-0.35, 0.35);

    let payloadPowerKw =
      profile.sar_power_kw_min && profile.sar_power_kw_max
        ? (profile.sar_power_kw_min + profile.sar_power_kw_max) / 2 +
          Math.sin(t * 0.38) * 0.16 +
          rand(-0.04, 0.04)
        : sat.id === 'SAT-BETA-04'
          ? 1.05 + Math.sin(t * 0.3) * 0.08
          : 0.72 + Math.sin(t * 0.35) * 0.07;

    let signalLatencyMs = sat.base_latency_ms + Math.sin(t * 0.6) * 3.5 + rand(-1.5, 2.0);
    let isAnomaly = false;
    let health = 97.4 + Math.sin(t * 0.2) * 1.4 + rand(-0.4, 0.4);

    // Apply realistic fault signatures scaled by fault_intensity (0..1)
    const intensity = sat.fault_intensity;
    if (sat.active_fault === 'THERMAL_RUNAWAY' && intensity > 0.02) {
      solarArrayTemp = profile.solar_temp_max_c + 44 * intensity + rand(-3, 6) * intensity;
      batteryVoltage -= 2.4 * intensity;
      linkMarginDb -= 2.2 * intensity;
      health -= 46 * intensity;
      isAnomaly = solarArrayTemp > profile.solar_temp_max_c;
    } else if (sat.active_fault === 'BATTERY_DRAIN' && intensity > 0.02) {
      batteryVoltage = profile.battery_v_min - 4.8 * intensity + rand(-0.6, 0.3) * intensity;
      solarArrayTemp += 12 * intensity;
      payloadPowerKw += 0.38 * intensity;
      linkMarginDb -= 2.8 * intensity;
      health -= 45 * intensity;
      isAnomaly = batteryVoltage < profile.battery_v_min;
    } else if (sat.active_fault === 'REACTION_WHEEL_VIBRATION' && intensity > 0.02) {
      const osc = Math.sin(step * 1.9) * 850;
      reactionWheelRpm = profile.wheel_rpm_max + 1700 * intensity + osc * intensity;
      wheelVibrationG = profile.wheel_vib_max_g + 0.21 * intensity + Math.abs(Math.sin(step * 1.5)) * 0.08 * intensity;
      linkMarginDb -= 4.5 * intensity;
      signalStrengthDbm -= 8.0 * intensity;
      health -= 39 * intensity;
      isAnomaly = wheelVibrationG >= profile.wheel_vib_max_g;
    } else if (sat.active_fault === 'COMMS_BLACKOUT' && intensity > 0.02) {
      signalStrengthDbm = profile.signal_dbm_min - 24 * intensity + rand(-4, 2) * intensity;
      linkMarginDb = Math.max(2.0, (profile.link_metric_unit === 'dB' ? profile.link_metric_min : 12) - 11.5 * intensity);
      signalLatencyMs = sat.base_latency_ms + 680 * intensity + rand(-35, 110) * intensity;
      health -= 51 * intensity;
      isAnomaly = signalStrengthDbm < profile.signal_dbm_min;
    }

    // Clamp physical limits matching Firestore validation rules
    batteryVoltage = Math.max(14, Math.min(36, batteryVoltage));
    solarArrayTemp = Math.max(-140, Math.min(180, solarArrayTemp));
    reactionWheelRpm = Math.max(400, Math.min(9200, reactionWheelRpm));
    wheelVibrationG = Math.max(0.01, Math.min(1.5, wheelVibrationG));
    signalStrengthDbm = Math.max(-150, Math.min(-40, signalStrengthDbm));
    linkMarginDb = Math.max(1.0, Math.min(35.0, linkMarginDb));
    payloadPowerKw = Math.max(0.1, Math.min(4.5, payloadPowerKw));
    signalLatencyMs = Math.max(12, Math.min(2400, signalLatencyMs));
    health = Math.max(18, Math.min(100, health));

    sat.health_score = round(health, 1);
    sat.last_contact = timestamp;

    if (sat.recovering && sat.fault_intensity <= 0.06) {
      sat.recovering = false;
      sat.active_fault = 'NONE';
      sat.fault_intensity = 0;
      sat.status = 'NOMINAL';
    } else if (sat.recovering) {
      sat.status = 'RECOVERING';
    } else if (sat.active_fault !== 'NONE') {
      sat.status = isAnomaly ? 'CRITICAL' : 'WARNING';
    } else {
      sat.status = 'NOMINAL';
    }

    return {
      id: createId('tlm'),
      satellite_id: sat.id,
      timestamp,
      battery_voltage: round(batteryVoltage, 2),
      solar_array_temp: round(solarArrayTemp, 1),
      reaction_wheel_rpm: Math.round(reactionWheelRpm),
      wheel_vibration_g: round(wheelVibrationG, 3),
      signal_strength_dbm: round(signalStrengthDbm, 1),
      link_margin_db: round(linkMarginDb, 1),
      payload_power_kw: round(payloadPowerKw, 2),
      fuel_level_pct: round(sat.fuel_level_pct, 2),
      signal_latency_ms: Math.round(signalLatencyMs),
      orbital_phase: orbitalPhase,
      is_anomaly: isAnomaly,
      fault_type: sat.active_fault,
    };
  }

  public step(): {
    ticks: Record<string, TelemetryPoint>;
    satellite_summary: Array<{
      id: string;
      status: SatelliteStatus;
      health_score: number;
      signal_latency_ms: number;
      uptime_pct: number;
      active_fault: FaultType;
      last_contact: string;
      fuel_level_pct: number;
      orbital_phase: OrbitalPhase;
    }>;
    autoLog?: OperationalLogEntry;
  } {
    this.tickCount += 1;
    const nowIso = new Date().toISOString();
    const ticks: Record<string, TelemetryPoint> = {};
    const summaries: Array<{
      id: string;
      status: SatelliteStatus;
      health_score: number;
      signal_latency_ms: number;
      uptime_pct: number;
      active_fault: FaultType;
      last_contact: string;
      fuel_level_pct: number;
      orbital_phase: OrbitalPhase;
    }> = [];
    let autoLog: OperationalLogEntry | undefined;

    for (const sat of this.satellites.values()) {
      if (sat.recovering) {
        sat.fault_intensity = Math.max(0, sat.fault_intensity - 0.36);
      } else if (sat.active_fault !== 'NONE') {
        sat.fault_intensity = Math.min(1, sat.fault_intensity + 0.35);
      } else if (sat.id === 'SAT-ALPHA-01') {
        // Gentle bounded drift so predictive watch remains visible without tripping a false fault
        sat.drift_vib_g = Math.min(0.052, sat.drift_vib_g + 0.00018);
      }

      sat.fuel_level_pct = Math.max(12, sat.fuel_level_pct - 0.0003);

      const point = this.computePoint(sat, this.tickCount, nowIso);
      sat.history.push(point);
      if (sat.history.length > MAX_HISTORY_POINTS) {
        sat.history.shift();
      }

      ticks[sat.id] = point;
      summaries.push({
        id: sat.id,
        status: sat.status,
        health_score: sat.health_score,
        signal_latency_ms: point.signal_latency_ms,
        uptime_pct: sat.active_fault === 'NONE' ? sat.base_uptime_pct : round(sat.base_uptime_pct - 0.31, 2),
        active_fault: sat.active_fault,
        last_contact: sat.last_contact,
        fuel_level_pct: round(sat.fuel_level_pct, 2),
        orbital_phase: point.orbital_phase ?? 'SUNLIT',
      });

      if (!sat.recovering && sat.active_fault !== 'NONE' && this.tickCount % 6 === 0 && !autoLog) {
        autoLog = this.appendLog(
          sat.id,
          this.faultSubsystem(sat.active_fault),
          'WARN',
          this.periodicFaultMessage(sat.id, sat.active_fault, point)
        );
      }
    }

    return { ticks, satellite_summary: summaries, autoLog };
  }

  private faultSubsystem(fault: FaultType): SubsystemType {
    switch (fault) {
      case 'THERMAL_RUNAWAY':
        return 'THERMAL';
      case 'BATTERY_DRAIN':
        return 'POWER';
      case 'REACTION_WHEEL_VIBRATION':
        return 'ADCS';
      case 'COMMS_BLACKOUT':
        return 'COMMS';
      default:
        return 'SYSTEM';
    }
  }

  private periodicFaultMessage(satId: string, fault: FaultType, pt: TelemetryPoint): string {
    const profile = SATELLITE_PROFILES[satId] ?? SATELLITE_PROFILES['SAT-ALPHA-01'];
    switch (fault) {
      case 'THERMAL_RUNAWAY':
        return `Sustained thermal excursion: solar array sensor reading ${pt.solar_array_temp.toFixed(1)}°C (max ${profile.solar_temp_max_c}°C).`;
      case 'BATTERY_DRAIN':
        return `Primary EPS bus voltage sag persisting at ${pt.battery_voltage.toFixed(2)} V (min ${profile.battery_v_min} V); discharge rate elevated.`;
      case 'REACTION_WHEEL_VIBRATION':
        return `ADCS jitter persists: RW-2 vibration at ${pt.wheel_vibration_g.toFixed(3)} g (${pt.reaction_wheel_rpm} RPM).`;
      case 'COMMS_BLACKOUT':
        return `Downlink SNR degraded to ${pt.link_margin_db.toFixed(1)} dB (${pt.signal_strength_dbm.toFixed(1)} dBm, latency ${pt.signal_latency_ms} ms).`;
      default:
        return 'Telemetry nominal.';
    }
  }

  public appendLog(
    satelliteId: string,
    subsystem: SubsystemType,
    severity: LogSeverity,
    message: string
  ): OperationalLogEntry {
    const entry: OperationalLogEntry = {
      id: createId('log'),
      satellite_id: satelliteId,
      timestamp: new Date().toISOString(),
      subsystem,
      severity,
      message,
      source: 'live',
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS) {
      this.logs.pop();
    }
    return entry;
  }

  public injectFault(
    satelliteId: string,
    faultType: Exclude<FaultType, 'NONE'>,
    triggeredBy: string
  ): {
    satellite: SatelliteState;
    point: TelemetryPoint;
    log: OperationalLogEntry;
    beforeWindow: TelemetryPoint[];
  } {
    const sat = this.satellites.get(satelliteId);
    if (!sat) {
      throw new Error(`Unknown satellite: ${satelliteId}`);
    }

    const profile = SATELLITE_PROFILES[sat.id] ?? SATELLITE_PROFILES['SAT-ALPHA-01'];
    sat.active_fault = faultType;
    sat.recovering = false;
    sat.fault_intensity = 0.88;

    const now = Date.now();
    // Push 4 rapid anomaly frames so charts & before-comparison show an unmistakable drop/spike
    let lastPoint!: TelemetryPoint;
    for (let i = 3; i >= 0; i--) {
      const ts = new Date(now - i * 400).toISOString();
      lastPoint = this.computePoint(sat, ++this.tickCount, ts);
      sat.history.push(lastPoint);
      if (sat.history.length > MAX_HISTORY_POINTS) sat.history.shift();
    }

    const beforeWindow = sat.history.slice(-12);

    const phaseLabel = lastPoint.orbital_phase === 'ECLIPSE' ? 'Eclipse' : 'Sunlit';
    const msgMap: Record<Exclude<FaultType, 'NONE'>, string> = {
      THERMAL_RUNAWAY: `CRITICAL [${phaseLabel}]: Solar array thermal runaway (${lastPoint.solar_array_temp.toFixed(1)}°C > ${profile.solar_temp_max_c}°C limit). Radiator bypass suspected. [Injected by ${triggeredBy}]`,
      BATTERY_DRAIN: `CRITICAL [${phaseLabel}]: Unscheduled battery drain spike (${lastPoint.battery_voltage.toFixed(2)} V < ${profile.battery_v_min} V floor). Parasitic load suspected. [Injected by ${triggeredBy}]`,
      REACTION_WHEEL_VIBRATION: `CRITICAL [${phaseLabel}]: Reaction wheel RW-2 vibration surge (${lastPoint.wheel_vibration_g.toFixed(3)} g > ${profile.wheel_vib_max_g} g limit, ${lastPoint.reaction_wheel_rpm} RPM). [Injected by ${triggeredBy}]`,
      COMMS_BLACKOUT: `CRITICAL [${phaseLabel}]: RF downlink carrier collapse (${lastPoint.link_margin_db.toFixed(1)} dB margin, ${lastPoint.signal_strength_dbm.toFixed(1)} dBm, latency ${lastPoint.signal_latency_ms} ms). [Injected by ${triggeredBy}]`,
    };

    const log = this.appendLog(
      sat.id,
      this.faultSubsystem(faultType),
      'CRITICAL',
      msgMap[faultType]
    );

    return { satellite: this.serialize(sat), point: lastPoint, log, beforeWindow };
  }

  public recoverSatellite(
    satelliteId: string,
    executedBy: string
  ): {
    satellite: SatelliteState;
    point: TelemetryPoint;
    log: OperationalLogEntry;
    afterWindow: TelemetryPoint[];
  } {
    const sat = this.satellites.get(satelliteId);
    if (!sat) {
      throw new Error(`Unknown satellite: ${satelliteId}`);
    }

    const previousFault = sat.active_fault;
    sat.active_fault = 'NONE';
    sat.recovering = false;
    sat.fault_intensity = 0;
    sat.drift_vib_g = 0;

    const now = Date.now();
    let lastPoint!: TelemetryPoint;
    const afterWindow: TelemetryPoint[] = [];
    // Populate 6 stabilized post-recovery frames immediately for Before-and-After charts
    for (let i = 5; i >= 0; i--) {
      const ts = new Date(now - i * 350).toISOString();
      lastPoint = this.computePoint(sat, ++this.tickCount, ts);
      sat.history.push(lastPoint);
      if (sat.history.length > MAX_HISTORY_POINTS) sat.history.shift();
      afterWindow.push(lastPoint);
    }

    const log = this.appendLog(
      sat.id,
      this.faultSubsystem(previousFault),
      'INFO',
      `Mission Health Restored – Simulated: Recovery approved & executed by ${executedBy}. Fault ${previousFault === 'NONE' ? 'check' : previousFault} cleared; subsystems stabilized within nominal range.`
    );

    return { satellite: this.serialize(sat), point: lastPoint, log, afterWindow };
  }

  public resetFleet(): void {
    this.satellites.clear();
    this.logs = [];
    this.tickCount = 0;
    this.seedInitialFleet();
  }

  private serialize(sat: InternalSatellite): SatelliteState {
    const latest = sat.history[sat.history.length - 1];
    return {
      id: sat.id,
      fleet_id: FLEET_ID,
      name: sat.name,
      orbit_type: sat.orbit_type,
      status: sat.status,
      last_contact: sat.last_contact,
      altitude_km: sat.altitude_km,
      inclination_deg: sat.inclination_deg,
      uptime_pct: sat.active_fault === 'NONE' ? sat.base_uptime_pct : round(sat.base_uptime_pct - 0.31, 2),
      signal_latency_ms: latest.signal_latency_ms,
      health_score: sat.health_score,
      active_fault: sat.active_fault,
      mission_role: sat.mission_role,
      fuel_level_pct: round(sat.fuel_level_pct, 2),
      orbital_phase: latest.orbital_phase ?? 'SUNLIT',
      latest,
      history: [...sat.history],
    };
  }

  public getAllSatellites(): SatelliteState[] {
    return Array.from(this.satellites.values()).map((sat) => this.serialize(sat));
  }

  public getSatellite(id: string): SatelliteState | undefined {
    const sat = this.satellites.get(id);
    return sat ? this.serialize(sat) : undefined;
  }

  public getLogs(limit = 100): OperationalLogEntry[] {
    return this.logs.slice(0, limit);
  }
}
