import {
  getSatelliteProfile,
  type PredictiveAlert,
  type SatelliteNominalProfile,
  type SatelliteState,
  type TelemetryPoint,
  type TwinSubsystemSnapshot,
  type TwinSubsystemState,
} from '../types/orbital.ts';

/**
 * Computes ordinary least-squares linear slope (change per hour) over a sequence of
 * timestamped telemetry values.
 */
export function computeSlopePerHour(points: Array<{ tMs: number; y: number }>): number {
  if (points.length < 2) return 0;
  const t0 = points[0].tMs;
  const xs = points.map((p) => (p.tMs - t0) / 3_600_000);
  const ys = points.map((p) => p.y);

  const n = xs.length;
  const meanX = xs.reduce((acc, v) => acc + v, 0) / n;
  const meanY = ys.reduce((acc, v) => acc + v, 0) / n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    num += dx * (ys[i] - meanY);
    den += dx * dx;
  }

  if (den <= 1e-12) return 0;
  return num / den;
}

export function computeMovingAverage(values: number[], windowSize = 6): number {
  if (values.length === 0) return 0;
  const slice = values.slice(-Math.max(1, windowSize));
  return slice.reduce((acc, v) => acc + v, 0) / slice.length;
}

export function formatEtt(ettMinutes: number | null): string {
  if (ettMinutes === null || !Number.isFinite(ettMinutes)) return 'Stable (>24 h)';
  if (ettMinutes <= 0) return 'Breached now';
  if (ettMinutes < 1) return '< 1 min';
  if (ettMinutes < 60) return `${Math.round(ettMinutes)} min`;
  const hours = ettMinutes / 60;
  if (hours < 24) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} d`;
}

function estimateMinutesToThreshold(
  currentValue: number,
  thresholdValue: number,
  slopePerHour: number,
  direction: 'above' | 'below'
): number | null {
  if (direction === 'above') {
    if (currentValue >= thresholdValue) return 0;
    if (slopePerHour <= 0.0005) return null;
    return ((thresholdValue - currentValue) / slopePerHour) * 60;
  }
  if (currentValue <= thresholdValue) return 0;
  if (slopePerHour >= -0.0005) return null;
  return ((currentValue - thresholdValue) / Math.abs(slopePerHour)) * 60;
}

function classifyAlertStatus(
  breached: boolean,
  ettMinutes: number | null,
  driftingTowardThreshold: boolean
): PredictiveAlert['status'] {
  if (breached) return 'BREACHED';
  if (ettMinutes !== null && ettMinutes <= 90) return 'DEGRADING';
  if (driftingTowardThreshold && ettMinutes !== null && ettMinutes <= 480) return 'WATCH';
  return 'STABLE';
}

/**
 * Analyzes rolling historical telemetry using linear regression slopes and moving averages
 * to detect early subsystem degradation before hard threshold breaches.
 */
export function analyzePredictiveMaintenance(
  satellite: Pick<SatelliteState, 'id' | 'history' | 'latest'>,
  profileOverride?: SatelliteNominalProfile
): PredictiveAlert[] {
  const profile = profileOverride ?? getSatelliteProfile(satellite.id);
  const windowPts = satellite.history.slice(-18);
  const latest = satellite.latest;
  const alerts: PredictiveAlert[] = [];

  const toSeries = (picker: (p: TelemetryPoint) => number) =>
    windowPts.map((p) => ({
      tMs: Date.parse(p.timestamp),
      y: picker(p),
    }));

  // 1. Reaction Wheel Vibration (ADCS)
  const vibSeries = toSeries((p) => p.wheel_vibration_g);
  const vibSlope = computeSlopePerHour(vibSeries);
  const vibAvg = computeMovingAverage(vibSeries.map((s) => s.y), 6);
  const vibBreached = latest.wheel_vibration_g >= profile.wheel_vib_max_g;
  const vibEtt = estimateMinutesToThreshold(
    latest.wheel_vibration_g,
    profile.wheel_vib_max_g,
    vibSlope,
    'above'
  );
  const vibDrifting = vibSlope >= 0.004;
  alerts.push({
    id: `${satellite.id}-adcs-vib`,
    satellite_id: satellite.id,
    subsystem: 'ADCS',
    metric: 'Reaction Wheel Vibration',
    current_value: Number(latest.wheel_vibration_g.toFixed(3)),
    threshold_value: profile.wheel_vib_max_g,
    unit: 'g',
    slope_per_hour: Number(vibSlope.toFixed(3)),
    moving_avg: Number(vibAvg.toFixed(3)),
    estimated_time_to_threshold: formatEtt(vibEtt),
    ett_minutes: vibEtt !== null ? Math.round(vibEtt * 10) / 10 : null,
    status: classifyAlertStatus(vibBreached, vibEtt, vibDrifting),
    message: vibBreached
      ? `Reaction wheel vibration on ${satellite.id} (${latest.wheel_vibration_g.toFixed(3)}g) has exceeded the ${profile.wheel_vib_max_g}g limit.`
      : vibDrifting
        ? `Reaction wheel vibration on ${satellite.id} has increased (${vibSlope >= 0 ? '+' : ''}${vibSlope.toFixed(3)}g/hr over last ${windowPts.length} cycles). Potential bearing degradation detected.`
        : `Reaction wheel vibration on ${satellite.id} remains stable below ${profile.wheel_vib_max_g}g.`,
    recommended_action: vibBreached
      ? 'Shift to redundant 4-wheel skewed attitude mode and initiate momentum desaturation immediately.'
      : vibDrifting
        ? 'Schedule RW-2 bearing friction diagnostic pass and prepare standby wheel spin-up.'
        : 'Continue routine ADCS vibration trending on next ascending pass.',
  });

  // 2. Battery Bus Voltage (POWER)
  const voltSeries = toSeries((p) => p.battery_voltage);
  const voltSlope = computeSlopePerHour(voltSeries);
  const voltAvg = computeMovingAverage(voltSeries.map((s) => s.y), 6);
  const voltBreached = latest.battery_voltage < profile.battery_v_min;
  const voltEtt = estimateMinutesToThreshold(
    latest.battery_voltage,
    profile.battery_v_min,
    voltSlope,
    'below'
  );
  const voltDrifting = voltSlope <= -0.35;
  alerts.push({
    id: `${satellite.id}-power-volt`,
    satellite_id: satellite.id,
    subsystem: 'POWER',
    metric: 'Battery Bus Voltage',
    current_value: Number(latest.battery_voltage.toFixed(2)),
    threshold_value: profile.battery_v_min,
    unit: 'V',
    slope_per_hour: Number(voltSlope.toFixed(2)),
    moving_avg: Number(voltAvg.toFixed(2)),
    estimated_time_to_threshold: formatEtt(voltEtt),
    ett_minutes: voltEtt !== null ? Math.round(voltEtt * 10) / 10 : null,
    status: classifyAlertStatus(voltBreached, voltEtt, voltDrifting),
    message: voltBreached
      ? `Battery bus voltage on ${satellite.id} (${latest.battery_voltage.toFixed(2)}V) dropped below nominal floor ${profile.battery_v_min}V.`
      : voltDrifting
        ? `Battery voltage trending down (${voltSlope.toFixed(2)}V/hr). Early discharge anomaly risk detected.`
        : `Battery bus holding inside nominal window (${profile.battery_v_min}–${profile.battery_v_max}V).`,
    recommended_action: voltBreached
      ? 'Shed non-essential payload load and switch primary EPS bus to redundant battery string.'
      : voltDrifting
        ? 'Audit eclipse duty cycle and inspect charge regulator balancing telemetry.'
        : 'Maintain standard EPS trickle-balance schedule.',
  });

  // 3. Solar Array Temperature (THERMAL)
  const tempSeries = toSeries((p) => p.solar_array_temp);
  const tempSlope = computeSlopePerHour(tempSeries);
  const tempAvg = computeMovingAverage(tempSeries.map((s) => s.y), 6);
  const tempBreached = latest.solar_array_temp > profile.solar_temp_max_c;
  const tempEtt = estimateMinutesToThreshold(
    latest.solar_array_temp,
    profile.solar_temp_max_c,
    tempSlope,
    'above'
  );
  const tempDrifting = tempSlope >= 4.0;
  alerts.push({
    id: `${satellite.id}-thermal-solar`,
    satellite_id: satellite.id,
    subsystem: 'THERMAL',
    metric: 'Solar Array Temperature',
    current_value: Number(latest.solar_array_temp.toFixed(1)),
    threshold_value: profile.solar_temp_max_c,
    unit: '°C',
    slope_per_hour: Number(tempSlope.toFixed(1)),
    moving_avg: Number(tempAvg.toFixed(1)),
    estimated_time_to_threshold: formatEtt(tempEtt),
    ett_minutes: tempEtt !== null ? Math.round(tempEtt * 10) / 10 : null,
    status: classifyAlertStatus(tempBreached, tempEtt, tempDrifting),
    message: tempBreached
      ? `Solar array temperature on ${satellite.id} (${latest.solar_array_temp.toFixed(1)}°C) exceeded max limit ${profile.solar_temp_max_c}°C.`
      : tempDrifting
        ? `Solar array temperature rising (${tempSlope >= 0 ? '+' : ''}${tempSlope.toFixed(1)}°C/hr). Monitor radiator louver efficiency.`
        : `Solar array thermal envelope nominal (${profile.solar_temp_min_c}°C to +${profile.solar_temp_max_c}°C).`,
    recommended_action: tempBreached
      ? 'Feather solar wings off-sun and enable redundant radiator louver loop B.'
      : tempDrifting
        ? 'Confirm louver actuator telemetry and prepare thermal load-shedding plan.'
        : 'Continue routine solar thermal monitoring.',
  });

  // 4. Downlink SNR / Ka-band Margin (COMMS) or SAR RF Draw (PAYLOAD)
  if (profile.link_metric_unit === 'kW') {
    const pwrSeries = toSeries((p) => p.payload_power_kw);
    const pwrSlope = computeSlopePerHour(pwrSeries);
    const pwrAvg = computeMovingAverage(pwrSeries.map((s) => s.y), 6);
    const pwrBreached = latest.payload_power_kw > profile.link_metric_max;
    const pwrEtt = estimateMinutesToThreshold(
      latest.payload_power_kw,
      profile.link_metric_max,
      pwrSlope,
      'above'
    );
    alerts.push({
      id: `${satellite.id}-payload-sar`,
      satellite_id: satellite.id,
      subsystem: 'PAYLOAD',
      metric: profile.link_metric_label,
      current_value: Number(latest.payload_power_kw.toFixed(2)),
      threshold_value: profile.link_metric_max,
      unit: 'kW',
      slope_per_hour: Number(pwrSlope.toFixed(2)),
      moving_avg: Number(pwrAvg.toFixed(2)),
      estimated_time_to_threshold: formatEtt(pwrEtt),
      ett_minutes: pwrEtt !== null ? Math.round(pwrEtt * 10) / 10 : null,
      status: classifyAlertStatus(pwrBreached, pwrEtt, pwrSlope >= 0.08),
      message: pwrBreached
        ? `SAR RF power draw on ${satellite.id} (${latest.payload_power_kw.toFixed(2)} kW) exceeded ${profile.link_metric_max} kW nominal ceiling.`
        : `SAR RF power draw within nominal ${profile.link_metric_min}–${profile.link_metric_max} kW operating band.`,
      recommended_action: pwrBreached
        ? 'Reduce SAR chirp duty cycle to standby imaging mode until power bus stabilizes.'
        : 'Continue monitoring synthetic aperture transmit power profile.',
    });
  } else {
    const linkSeries = toSeries((p) => p.link_margin_db);
    const linkSlope = computeSlopePerHour(linkSeries);
    const linkAvg = computeMovingAverage(linkSeries.map((s) => s.y), 6);
    const linkBreached = latest.link_margin_db < profile.link_metric_min;
    const linkEtt = estimateMinutesToThreshold(
      latest.link_margin_db,
      profile.link_metric_min,
      linkSlope,
      'below'
    );
    alerts.push({
      id: `${satellite.id}-comms-link`,
      satellite_id: satellite.id,
      subsystem: 'COMMS',
      metric: profile.link_metric_label,
      current_value: Number(latest.link_margin_db.toFixed(1)),
      threshold_value: profile.link_metric_min,
      unit: 'dB',
      slope_per_hour: Number(linkSlope.toFixed(1)),
      moving_avg: Number(linkAvg.toFixed(1)),
      estimated_time_to_threshold: formatEtt(linkEtt),
      ett_minutes: linkEtt !== null ? Math.round(linkEtt * 10) / 10 : null,
      status: classifyAlertStatus(linkBreached, linkEtt, linkSlope <= -0.8),
      message: linkBreached
        ? `${profile.link_metric_label} on ${satellite.id} (${latest.link_margin_db.toFixed(1)} dB) fell below ${profile.link_metric_min} dB nominal minimum.`
        : linkSlope <= -0.8
          ? `${profile.link_metric_label} drifting downward (${linkSlope.toFixed(1)} dB/hr). Check antenna tracking or rain fade.`
          : `${profile.link_metric_label} locked inside nominal ${profile.link_metric_min}–${profile.link_metric_max} dB range.`,
      recommended_action: linkBreached
        ? 'Fail over to S-band recovery beacon and hand off downlink to backup ground station.'
        : linkSlope <= -0.8
          ? 'Verify boresight pointing error and schedule diversity ground-station check.'
          : 'Maintain nominal high-gain RF link configuration.',
    });
  }

  const priority = { BREACHED: 0, DEGRADING: 1, WATCH: 2, STABLE: 3 };
  return alerts.sort((a, b) => priority[a.status] - priority[b.status]);
}

/**
 * Evaluates real-time subsystem visual state for the Interactive Digital Twin.
 */
export function buildDigitalTwinSubsystems(
  satellite: SatelliteState
): TwinSubsystemSnapshot[] {
  const profile = getSatelliteProfile(satellite.id);
  const latest = satellite.latest;

  const batteryCritical = latest.battery_voltage < profile.battery_v_min - 1.2 || satellite.active_fault === 'BATTERY_DRAIN';
  const batteryDegrading =
    !batteryCritical && (latest.battery_voltage < profile.battery_v_min || latest.battery_voltage > profile.battery_v_max);
  const batteryState: TwinSubsystemState = batteryCritical
    ? 'CRITICAL'
    : batteryDegrading
      ? 'DEGRADING'
      : 'NOMINAL';

  const solarCritical = latest.solar_array_temp > profile.solar_temp_max_c + 15 || satellite.active_fault === 'THERMAL_RUNAWAY';
  const solarDegrading =
    !solarCritical &&
    (latest.solar_array_temp > profile.solar_temp_max_c - 5 ||
      latest.solar_array_temp < profile.solar_temp_min_c);
  const solarState: TwinSubsystemState = solarCritical
    ? 'CRITICAL'
    : solarDegrading
      ? 'DEGRADING'
      : 'NOMINAL';

  const wheelCritical =
    latest.wheel_vibration_g >= profile.wheel_vib_max_g ||
    latest.reaction_wheel_rpm > profile.wheel_rpm_max ||
    satellite.active_fault === 'REACTION_WHEEL_VIBRATION';
  const wheelDegrading =
    !wheelCritical && latest.wheel_vibration_g >= profile.wheel_vib_max_g * 0.72;
  const wheelState: TwinSubsystemState = wheelCritical
    ? 'CRITICAL'
    : wheelDegrading
      ? 'DEGRADING'
      : 'NOMINAL';

  const commsCritical =
    latest.signal_strength_dbm < profile.signal_dbm_min ||
    (profile.link_metric_unit === 'dB' && latest.link_margin_db < profile.link_metric_min - 2) ||
    satellite.active_fault === 'COMMS_BLACKOUT';
  const commsDegrading =
    !commsCritical &&
    (profile.link_metric_unit === 'dB'
      ? latest.link_margin_db < profile.link_metric_min
      : latest.payload_power_kw > profile.link_metric_max);
  const commsState: TwinSubsystemState = commsCritical
    ? 'CRITICAL'
    : commsDegrading
      ? 'DEGRADING'
      : 'NOMINAL';

  return [
    {
      id: 'BATTERY',
      label: 'Battery & EPS Bus',
      subsystem: 'POWER',
      state: batteryState,
      headline_metric: `${latest.battery_voltage.toFixed(2)} V`,
      nominal_range: `${profile.battery_v_min.toFixed(1)}–${profile.battery_v_max.toFixed(1)} V`,
      summary:
        batteryState === 'CRITICAL'
          ? 'Abnormal discharge / bus voltage droop detected — isolate secondary loads.'
          : batteryState === 'DEGRADING'
            ? 'Voltage near nominal boundary — monitor eclipse transition.'
            : 'Primary and redundant lithium-ion buses balanced and nominal.',
      details: [
        { label: 'Bus Voltage', value: `${latest.battery_voltage.toFixed(2)} V` },
        { label: 'Nominal Range', value: `${profile.battery_v_min}–${profile.battery_v_max} V` },
        { label: 'Payload Draw', value: `${latest.payload_power_kw.toFixed(2)} kW` },
        { label: 'Propellant Reserve', value: `${latest.fuel_level_pct.toFixed(1)}%` },
      ],
    },
    {
      id: 'SOLAR_PANELS',
      label: 'Solar Panels & Thermal',
      subsystem: 'THERMAL',
      state: solarState,
      headline_metric: `${latest.solar_array_temp.toFixed(1)} °C`,
      nominal_range: `${profile.solar_temp_min_c}°C to +${profile.solar_temp_max_c}°C`,
      summary:
        solarState === 'CRITICAL'
          ? 'Thermal runaway excursion — feather wings and activate backup louver loop.'
          : solarState === 'DEGRADING'
            ? 'Array temperature drifting toward thermal ceiling — inspect shading/louvers.'
            : 'Sun-vector tracking locked; radiator equilibrium nominal.',
      details: [
        { label: 'Array Temp', value: `${latest.solar_array_temp.toFixed(1)} °C` },
        { label: 'Nominal Envelope', value: `${profile.solar_temp_min_c} to +${profile.solar_temp_max_c} °C` },
        { label: 'Orbit Class', value: `${profile.orbit_type} (${profile.altitude_km.toLocaleString()} km)` },
      ],
    },
    {
      id: 'REACTION_WHEELS',
      label: 'Reaction Wheels (ADCS)',
      subsystem: 'ADCS',
      state: wheelState,
      headline_metric: `${latest.wheel_vibration_g.toFixed(3)} g`,
      nominal_range: `< ${profile.wheel_vib_max_g.toFixed(2)} g`,
      summary:
        wheelState === 'CRITICAL'
          ? 'Excessive harmonic bearing vibration — bypass RW-2 and dump momentum.'
          : wheelState === 'DEGRADING'
            ? 'Gradual vibration rise detected — potential bearing wear trending.'
            : 'Three-axis fine pointing stable within attitude deadband.',
      details: [
        { label: 'Vibration', value: `${latest.wheel_vibration_g.toFixed(3)} g` },
        { label: 'Vibration Limit', value: `< ${profile.wheel_vib_max_g.toFixed(2)} g` },
        { label: 'RW-2 Speed', value: `${latest.reaction_wheel_rpm.toLocaleString()} RPM` },
        { label: 'RPM Limit', value: `< ${profile.wheel_rpm_max.toLocaleString()} RPM` },
      ],
    },
    {
      id: 'COMMS_ANTENNA',
      label: 'Communication Antenna',
      subsystem: 'COMMS',
      state: commsState,
      headline_metric:
        profile.link_metric_unit === 'dB'
          ? `${latest.link_margin_db.toFixed(1)} dB`
          : `${latest.payload_power_kw.toFixed(2)} kW`,
      nominal_range: `${profile.link_metric_min}–${profile.link_metric_max} ${profile.link_metric_unit}`,
      summary:
        commsState === 'CRITICAL'
          ? 'Downlink carrier loss / severe SNR collapse — engage S-band recovery beacon.'
          : commsState === 'DEGRADING'
            ? 'Link margin narrowing below nominal window — verify boresight.'
            : 'Ground station carrier locked with healthy margin.',
      details: [
        {
          label: profile.link_metric_label,
          value: `${profile.link_metric_unit === 'dB' ? latest.link_margin_db.toFixed(1) : latest.payload_power_kw.toFixed(2)} ${profile.link_metric_unit}`,
        },
        { label: 'RF Signal (dBm)', value: `${latest.signal_strength_dbm.toFixed(1)} dBm` },
        { label: 'Round-Trip Latency', value: `${latest.signal_latency_ms} ms` },
      ],
    },
  ];
}

export function telemetryHistoryToCsv(satellite: SatelliteState): string {
  const header = [
    '# SIMULATED TELEMETRY — SATGuard AI',
    `# Satellite: ${satellite.id} (${satellite.name})`,
    'timestamp,battery_voltage_v,solar_array_temp_c,wheel_vibration_g,reaction_wheel_rpm,link_margin_db,payload_power_kw,signal_strength_dbm,signal_latency_ms,fuel_level_pct,is_anomaly,fault_type',
  ];
  const rows = satellite.history.map((p) =>
    [
      p.timestamp,
      p.battery_voltage,
      p.solar_array_temp,
      p.wheel_vibration_g,
      p.reaction_wheel_rpm,
      p.link_margin_db,
      p.payload_power_kw,
      p.signal_strength_dbm,
      p.signal_latency_ms,
      p.fuel_level_pct,
      p.is_anomaly,
      p.fault_type,
    ].join(',')
  );
  return [...header, ...rows].join('\n');
}
