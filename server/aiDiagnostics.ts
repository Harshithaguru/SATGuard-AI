import { GoogleGenAI } from '@google/genai';
import {
  getSatelliteProfile,
  severityScoreToLevel,
  type DiagnosticEvidenceItem,
  type DiagnosticResult,
  type FaultType,
  type OperationalLogEntry,
  type SatelliteState,
  type SubsystemType,
  type TelemetryPoint,
} from '../src/types/orbital.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function truncateCleanly(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  const slice = trimmed.slice(0, maxLen - 1);
  const lastBreak = Math.max(slice.lastIndexOf(' '), slice.lastIndexOf(','), slice.lastIndexOf(';'));
  return `${(lastBreak > maxLen * 0.6 ? slice.slice(0, lastBreak) : slice).trim()}…`;
}

function buildEvidenceCitations(
  telemetryWindow: TelemetryPoint[],
  logs: OperationalLogEntry[]
): DiagnosticEvidenceItem[] {
  const evidence: DiagnosticEvidenceItem[] = [];
  if (telemetryWindow.length >= 1) {
    const first = telemetryWindow[0];
    const last = telemetryWindow[telemetryWindow.length - 1];
    evidence.push({
      source: 'TELEMETRY',
      timestamp: first.timestamp.slice(11, 19),
      detail: `Window start: Bus ${first.battery_voltage.toFixed(2)} V · Temp ${first.solar_array_temp.toFixed(1)}°C · Vib ${first.wheel_vibration_g.toFixed(3)} g · Link ${first.link_margin_db.toFixed(1)} dB.`,
    });
    evidence.push({
      source: 'TELEMETRY',
      timestamp: last.timestamp.slice(11, 19),
      detail: `Latest frame: Bus ${last.battery_voltage.toFixed(2)} V · Temp ${last.solar_array_temp.toFixed(1)}°C · Vib ${last.wheel_vibration_g.toFixed(3)} g · Link ${last.link_margin_db.toFixed(1)} dB.`,
    });
  }

  const criticalOrWarnLogs = logs
    .filter((l) => l.severity === 'CRITICAL' || l.severity === 'WARN')
    .slice(0, 2);
  const citedLogs = criticalOrWarnLogs.length > 0 ? criticalOrWarnLogs : logs.slice(0, 1);
  for (const l of citedLogs) {
    evidence.push({
      source: 'LOG',
      timestamp: l.timestamp.slice(11, 19),
      detail: `[${l.severity}/${l.subsystem}] ${truncateCleanly(l.message, 150)}`,
    });
  }
  return evidence;
}

function buildFallbackPlaybook(
  satellite: SatelliteState,
  telemetryWindow: TelemetryPoint[],
  logs: OperationalLogEntry[],
  noteOverride?: string
): DiagnosticResult {
  const profile = getSatelliteProfile(satellite.id);
  const first = telemetryWindow[0] ?? satellite.latest;
  const latest = telemetryWindow[telemetryWindow.length - 1] ?? satellite.latest;
  const fault: FaultType = latest.fault_type !== 'NONE' ? latest.fault_type : satellite.active_fault;
  const evidence = buildEvidenceCitations(telemetryWindow, logs);

  const deltaVolt = latest.battery_voltage - first.battery_voltage;
  const deltaTemp = latest.solar_array_temp - first.solar_array_temp;
  const deltaVib = latest.wheel_vibration_g - first.wheel_vibration_g;
  const deltaLink = latest.link_margin_db - first.link_margin_db;

  const modelNote =
    noteOverride ||
    'Structured deterministic diagnostic generated (live Gemini unavailable or GEMINI_API_KEY unset).';

  const orbitalPhase = latest.orbital_phase ?? satellite.orbital_phase ?? 'SUNLIT';
  const phaseWord = orbitalPhase === 'ECLIPSE' ? 'Eclipse' : 'Sunlit';

  if (fault === 'BATTERY_DRAIN') {
    const deviation = (latest.battery_voltage - profile.battery_v_min).toFixed(2);
    const phaseRationale =
      orbitalPhase === 'ECLIPSE'
        ? `Satellite is currently in **Eclipse** (no solar charging active), so batteries carry 100% of bus load and droop accelerates sharply under excess draw.`
        : `Satellite is currently in **Sunlit** phase (solar arrays illuminated), so a sharp voltage droop despite active solar generation strongly points to a parasitic load, short circuit, or MPPT controller fault.`;
    const secondaryCause =
      orbitalPhase === 'ECLIPSE'
        ? 'Extended eclipse discharge / cell string imbalance'
        : 'MPPT charge controller dropout during sunlit pass';

    return {
      fault_summary: `Severe EPS battery voltage droop on ${satellite.id} [${phaseWord}]: ${latest.battery_voltage.toFixed(2)} V (${deviation} V below ${profile.battery_v_min} V nominal floor).`,
      anomaly_type: 'BATTERY_DRAIN',
      severity_score: 90,
      severity_level: 'CRITICAL',
      abnormal_parameter: {
        metric: 'Battery Bus Voltage',
        current_value: `${latest.battery_voltage.toFixed(2)} V`,
        nominal_range: `${profile.battery_v_min.toFixed(1)}–${profile.battery_v_max.toFixed(1)} V`,
        deviation: `${deviation} V below minimum`,
      },
      telemetry_history_change: {
        summary: `${deltaVolt >= 0 ? '+' : ''}${deltaVolt.toFixed(2)} V shift across last ${telemetryWindow.length} frames (${phaseWord})`,
        delta_value: `${deltaVolt >= 0 ? '+' : ''}${deltaVolt.toFixed(2)} V`,
        window_label: `${telemetryWindow.length} frames`,
      },
      affected_subsystem: 'POWER',
      affected_subsystems: ['POWER', 'PAYLOAD'],
      probable_root_causes: [
        {
          rank: 1,
          cause: 'Parasitic load draw or shorted secondary payload rail',
          rationale: `Payload draw rose to ${latest.payload_power_kw.toFixed(2)} kW during ${phaseWord} phase while bus voltage fell sharply below ${profile.battery_v_min} V.`,
        },
        {
          rank: 2,
          cause: secondaryCause,
          rationale: phaseRationale.replaceAll('**', ''),
        },
      ],
      supporting_evidence: evidence,
      uncertainty_confidence: {
        level: 'High',
        score_pct: orbitalPhase === 'ECLIPSE' ? 82 : 86,
        confirmation_needed:
          orbitalPhase === 'ECLIPSE'
            ? 'Verify eclipse exit timing and individual battery cell string shunt currents.'
            : 'Confirm solar array MPPT current output and isolate secondary payload breakers.',
      },
      root_cause_explanation: `Telemetry indicates rapid EPS discharge on ${satellite.id} while in ${phaseWord} orbital phase, dropping from ${first.battery_voltage.toFixed(2)} V to ${latest.battery_voltage.toFixed(2)} V (${deltaVolt.toFixed(2)} V delta) below the ${profile.battery_v_min} V nominal floor. ${phaseRationale.replaceAll('**', '')}`,
      recommended_actions: [
        'Shed non-essential optical/SAR payload load immediately to preserve core avionics margin.',
        'Switch primary EPS distribution to redundant battery bus string B.',
        orbitalPhase === 'ECLIPSE'
          ? 'Conserve energy until eclipse exit; prepare solar array MPPT lock upon sunrise.'
          : 'Inspect solar array MPPT regulator output and isolate suspect payload power rail.',
        'Confirm bus voltage stabilizes above nominal floor before clearing safe-mode hold.',
        'Record post-recovery cell balance check in the incident audit timeline.',
      ],
      estimated_recovery_minutes: 14,
      orbital_phase: orbitalPhase,
      source: 'fallback_playbook',
      model_note: modelNote,
    };
  }

  if (fault === 'THERMAL_RUNAWAY') {
    const excess = (latest.solar_array_temp - profile.solar_temp_max_c).toFixed(1);
    return {
      fault_summary: `Critical solar array thermal excursion on ${satellite.id}: ${latest.solar_array_temp.toFixed(1)}°C (+${excess}°C above limit).`,
      anomaly_type: 'THERMAL_RUNAWAY',
      severity_score: 92,
      severity_level: 'CRITICAL',
      abnormal_parameter: {
        metric: 'Solar Array Temperature',
        current_value: `${latest.solar_array_temp.toFixed(1)} °C`,
        nominal_range: `${profile.solar_temp_min_c}°C to +${profile.solar_temp_max_c}°C`,
        deviation: `+${excess} °C above ceiling`,
      },
      telemetry_history_change: {
        summary: `${deltaTemp >= 0 ? '+' : ''}${deltaTemp.toFixed(1)}°C rise across last ${telemetryWindow.length} frames`,
        delta_value: `${deltaTemp >= 0 ? '+' : ''}${deltaTemp.toFixed(1)} °C`,
        window_label: `${telemetryWindow.length} frames`,
      },
      affected_subsystem: 'THERMAL',
      affected_subsystems: ['THERMAL', 'POWER'],
      probable_root_causes: [
        {
          rank: 1,
          cause: 'Stuck radiator louver actuator reducing heat rejection',
          rationale: `Temperature surged to ${latest.solar_array_temp.toFixed(1)}°C while voltage dipped to ${latest.battery_voltage.toFixed(2)} V.`,
        },
        {
          rank: 2,
          cause: 'Localized solar cell shunt bypass heating',
          rationale: 'Positive thermal feedback across irradiated strings elevates panel temperature rapidly.',
        },
      ],
      supporting_evidence: evidence,
      uncertainty_confidence: {
        level: 'Medium-High',
        score_pct: 79,
        confirmation_needed: 'Confirm louver actuator potentiometer readout and IR panel thermistor bank B.',
      },
      root_cause_explanation: `Solar array temperature on ${satellite.id} climbed ${deltaTemp.toFixed(1)}°C to ${latest.solar_array_temp.toFixed(1)}°C, breaching the ${profile.solar_temp_max_c}°C operating ceiling. This strongly indicates restricted radiator heat rejection or localized shunt heating feeding back into the power bus.`,
      recommended_actions: [
        'Command solar array wings 35° off-sun to reduce incident solar flux immediately.',
        'Switch active thermal control loop from primary channel A to redundant channel B.',
        'Throttle non-essential heaters and high-draw payload transmitters.',
        'Verify array temperature returns below nominal ceiling before resuming imaging.',
      ],
      estimated_recovery_minutes: 18,
      source: 'fallback_playbook',
      model_note: modelNote,
    };
  }

  if (fault === 'REACTION_WHEEL_VIBRATION') {
    const excess = (latest.wheel_vibration_g - profile.wheel_vib_max_g).toFixed(3);
    return {
      fault_summary: `ADCS reaction wheel RW-2 vibration surge on ${satellite.id}: ${latest.wheel_vibration_g.toFixed(3)} g (+${excess} g over limit).`,
      anomaly_type: 'REACTION_WHEEL_VIBRATION',
      severity_score: 85,
      severity_level: 'CRITICAL',
      abnormal_parameter: {
        metric: 'Reaction Wheel Vibration',
        current_value: `${latest.wheel_vibration_g.toFixed(3)} g`,
        nominal_range: `< ${profile.wheel_vib_max_g.toFixed(2)} g`,
        deviation: `+${excess} g above limit`,
      },
      telemetry_history_change: {
        summary: `${deltaVib >= 0 ? '+' : ''}${deltaVib.toFixed(3)} g shift across last ${telemetryWindow.length} frames`,
        delta_value: `${deltaVib >= 0 ? '+' : ''}${deltaVib.toFixed(3)} g`,
        window_label: `${telemetryWindow.length} frames`,
      },
      affected_subsystem: 'ADCS',
      affected_subsystems: ['ADCS', 'COMMS'],
      probable_root_causes: [
        {
          rank: 1,
          cause: 'Bearing micro-pitting or lubrication degradation on RW-2',
          rationale: `Vibration climbed to ${latest.wheel_vibration_g.toFixed(3)} g at ${latest.reaction_wheel_rpm} RPM, aligning with bearing harmonic wear.`,
        },
        {
          rank: 2,
          cause: 'Wheel momentum saturation inducing resonance',
          rationale: 'High wheel RPM reduces pointing stability and slightly degrades RF link margin.',
        },
      ],
      supporting_evidence: evidence,
      uncertainty_confidence: {
        level: 'Medium-High',
        score_pct: 77,
        confirmation_needed: 'Confirm FFT harmonic spectrum and RW-2 housing bearing temperature.',
      },
      root_cause_explanation: `Reaction wheel telemetry on ${satellite.id} reached ${latest.wheel_vibration_g.toFixed(3)} g (${latest.reaction_wheel_rpm} RPM), exceeding the ${profile.wheel_vib_max_g} g limit. Harmonic oscillation points to bearing wear or rotor saturation requiring immediate desaturation and wheel bypass.`,
      recommended_actions: [
        'Shift attitude control law to redundant 4-wheel skewed configuration bypassing RW-2.',
        'Execute magnetorquer momentum desaturation to reduce wheel speed below nominal ceiling.',
        'Verify gyro pointing jitter returns below threshold before locking fine pointing.',
        'Tag RW-2 for long-term preventive bearing wear trending.',
      ],
      estimated_recovery_minutes: 12,
      source: 'fallback_playbook',
      model_note: modelNote,
    };
  }

  if (fault === 'COMMS_BLACKOUT') {
    const minLink = profile.link_metric_unit === 'dB' ? profile.link_metric_min : 14;
    const drop = (latest.link_margin_db - minLink).toFixed(1);
    return {
      fault_summary: `RF downlink blackout on ${satellite.id}: link margin ${latest.link_margin_db.toFixed(1)} dB (${drop} dB below min).`,
      anomaly_type: 'COMMS_BLACKOUT',
      severity_score: 94,
      severity_level: 'CRITICAL',
      abnormal_parameter: {
        metric: profile.link_metric_unit === 'dB' ? profile.link_metric_label : 'RF Link Margin',
        current_value: `${latest.link_margin_db.toFixed(1)} dB`,
        nominal_range: `${minLink}–${profile.link_metric_unit === 'dB' ? profile.link_metric_max : 24} dB`,
        deviation: `${drop} dB below minimum`,
      },
      telemetry_history_change: {
        summary: `${deltaLink >= 0 ? '+' : ''}${deltaLink.toFixed(1)} dB change across last ${telemetryWindow.length} frames`,
        delta_value: `${deltaLink >= 0 ? '+' : ''}${deltaLink.toFixed(1)} dB`,
        window_label: `${telemetryWindow.length} frames`,
      },
      affected_subsystem: 'COMMS',
      affected_subsystems: ['COMMS', 'ADCS'],
      probable_root_causes: [
        {
          rank: 1,
          cause: 'Transponder TWTA overdrive trip or boresight pointing drift',
          rationale: `Carrier strength collapsed to ${latest.signal_strength_dbm.toFixed(1)} dBm with ${latest.signal_latency_ms} ms round-trip latency.`,
        },
        {
          rank: 2,
          cause: 'Severe atmospheric/solar scintillation along slant path',
          rationale: 'Rapid SNR degradation affects primary high-frequency downlink before omni beacon.',
        },
      ],
      supporting_evidence: evidence,
      uncertainty_confidence: {
        level: 'Medium-High',
        score_pct: 76,
        confirmation_needed: 'Confirm ground station elevation angle and backup site carrier lock.',
      },
      root_cause_explanation: `RF downlink telemetry on ${satellite.id} dropped to ${latest.link_margin_db.toFixed(1)} dB (${latest.signal_strength_dbm.toFixed(1)} dBm) with latency surging to ${latest.signal_latency_ms} ms, consistent with transponder protection trip or antenna pointing loss.`,
      recommended_actions: [
        'Fail over downlink transmitter to omni-directional S-band recovery beacon.',
        'Reset primary Ka/X-band amplifier protection latch after thermal clearance.',
        'Hand off contact window to diversity ground station site (Fairbanks / Hartebeesthoek).',
        'Verify packet sync exceeds 98.5% before re-enabling payload downlink.',
      ],
      estimated_recovery_minutes: 10,
      source: 'fallback_playbook',
      model_note: modelNote,
    };
  }

  return {
    fault_summary: `${satellite.id} operating within nominal limits (${satellite.health_score.toFixed(1)}% health score).`,
    anomaly_type: 'NOMINAL_HEALTH_CHECK',
    severity_score: 14,
    severity_level: 'LOW',
    abnormal_parameter: {
      metric: 'Overall Spacecraft Envelope',
      current_value: `${satellite.health_score.toFixed(1)}% health`,
      nominal_range: '90–100% nominal',
      deviation: 'Within limits',
    },
    telemetry_history_change: {
      summary: `Bus ${deltaVolt >= 0 ? '+' : ''}${deltaVolt.toFixed(2)} V · Vib ${deltaVib >= 0 ? '+' : ''}${deltaVib.toFixed(3)} g across ${telemetryWindow.length} frames`,
      delta_value: 'Nominal drift',
      window_label: `${telemetryWindow.length} frames`,
    },
    affected_subsystem: 'SYSTEM',
    affected_subsystems: ['SYSTEM'],
    probable_root_causes: [
      {
        rank: 1,
        cause: 'No active fault detected',
        rationale: `All primary metrics remain inside ${profile.orbit_type} operating thresholds.`,
      },
    ],
    supporting_evidence: evidence,
    uncertainty_confidence: {
      level: 'High',
      score_pct: 91,
      confirmation_needed: 'Routine post-pass verification of predictive bearing trend.',
    },
    root_cause_explanation: `All core subsystems on ${satellite.id} (${profile.name}) are operating within nominal bounds. Bus voltage (${latest.battery_voltage.toFixed(2)} V), solar array temperature (${latest.solar_array_temp.toFixed(1)}°C), and RF link margin (${latest.link_margin_db.toFixed(1)} dB) show no active threshold breaches.`,
    recommended_actions: [
      'Maintain automated anomaly threshold monitoring across all telemetry channels.',
      'Continue tracking predictive reaction wheel vibration trend over upcoming passes.',
      'Verify next ground-station contact ephemeris before scheduled payload tasking.',
    ],
    estimated_recovery_minutes: 0,
    orbital_phase: orbitalPhase,
    source: 'fallback_playbook',
    model_note: modelNote,
  };
}

export async function generateFaultDiagnostic(
  satellite: SatelliteState,
  telemetryWindow: TelemetryPoint[],
  logs: OperationalLogEntry[]
): Promise<DiagnosticResult> {
  const ai = getGeminiClient();
  if (!ai) {
    return buildFallbackPlaybook(satellite, telemetryWindow, logs);
  }

  const profile = getSatelliteProfile(satellite.id);
  const compactTelemetry = telemetryWindow.slice(-14).map((p) => ({
    t: p.timestamp.slice(11, 19),
    v: p.battery_voltage,
    temp_c: p.solar_array_temp,
    vib_g: p.wheel_vibration_g,
    rpm: p.reaction_wheel_rpm,
    link_db: p.link_margin_db,
    payload_kw: p.payload_power_kw,
    dbm: p.signal_strength_dbm,
    lat_ms: p.signal_latency_ms,
    anomaly: p.is_anomaly,
    fault: p.fault_type,
  }));

  const compactLogs = logs
    .slice(0, 12)
    .map((l) => `[${l.timestamp.slice(11, 19)}] [${l.severity}] [${l.subsystem}] ${l.message}`);

  const latestPhase = telemetryWindow[telemetryWindow.length - 1]?.orbital_phase ?? satellite.orbital_phase ?? 'SUNLIT';
  const phaseLabel = latestPhase === 'ECLIPSE' ? 'Eclipse (no solar charging)' : 'Sunlit (solar charging active)';

  const prompt = [
    `Analyze satellite ${satellite.id} (${profile.name}, orbit: ${profile.orbit_type}, altitude: ${profile.altitude_km} km, orbital_phase: ${phaseLabel}, health: ${satellite.health_score}%, active_fault: ${satellite.active_fault}).`,
    `Nominal limits: Battery ${profile.battery_v_min}-${profile.battery_v_max} V, Solar Temp ${profile.solar_temp_min_c} to +${profile.solar_temp_max_c} C, Wheel Vibration < ${profile.wheel_vib_max_g} g, ${profile.link_metric_label} ${profile.link_metric_min}-${profile.link_metric_max} ${profile.link_metric_unit}.`,
    latestPhase === 'ECLIPSE'
      ? 'Important orbital context: Because the satellite is in Eclipse, solar charging is absent — explicitly mention Eclipse impact in any battery drain explanation.'
      : 'Important orbital context: Because the satellite is in Sunlit phase, solar charging should be active — explicitly note that voltage droop while Sunlit strengthens suspicion of a parasitic load or MPPT fault.',
    `Recent SIMULATED telemetry window (JSON): ${JSON.stringify(compactTelemetry)}`,
    `Recent operational logs:\n${compactLogs.join('\n') || 'No recent logs.'}`,
    'Return an evidence-backed JSON diagnostic citing exact telemetry timestamps, abnormal parameter deviations, ranked root causes, confidence/uncertainty, and an ordered recovery playbook.',
  ].join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a Principal Aerospace Flight Dynamics & Fault Diagnostics Engineer supporting SATGuard AI. Ground every claim strictly in the provided simulated telemetry timestamps and operational logs. Never invent sensor IDs. Keep recommended_actions between 3 and 6 crisp actionable steps without leading step numbers.',
      input: prompt,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            fault_summary: {
              type: 'string',
              description: 'Concise one-sentence summary (under 180 chars) citing exact readings.',
            },
            anomaly_type: { type: 'string' },
            severity_score: { type: 'number' },
            abnormal_parameter: {
              type: 'object',
              properties: {
                metric: { type: 'string' },
                current_value: { type: 'string' },
                nominal_range: { type: 'string' },
                deviation: { type: 'string' },
              },
              required: ['metric', 'current_value', 'nominal_range', 'deviation'],
            },
            telemetry_history_change: {
              type: 'object',
              properties: {
                summary: { type: 'string' },
                delta_value: { type: 'string' },
                window_label: { type: 'string' },
              },
              required: ['summary', 'delta_value', 'window_label'],
            },
            affected_subsystem: {
              type: 'string',
              enum: ['POWER', 'ADCS', 'COMMS', 'THERMAL', 'PAYLOAD', 'PROPULSION', 'SYSTEM'],
            },
            affected_subsystems: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['POWER', 'ADCS', 'COMMS', 'THERMAL', 'PAYLOAD', 'PROPULSION', 'SYSTEM'],
              },
            },
            probable_root_causes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  rank: { type: 'number' },
                  cause: { type: 'string' },
                  rationale: { type: 'string' },
                },
                required: ['rank', 'cause', 'rationale'],
              },
            },
            supporting_evidence: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  source: { type: 'string', enum: ['TELEMETRY', 'LOG'] },
                  timestamp: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['source', 'timestamp', 'detail'],
              },
            },
            uncertainty_confidence: {
              type: 'object',
              properties: {
                level: { type: 'string' },
                score_pct: { type: 'number' },
                confirmation_needed: { type: 'string' },
              },
              required: ['level', 'score_pct', 'confirmation_needed'],
            },
            root_cause_explanation: { type: 'string' },
            recommended_actions: {
              type: 'array',
              items: { type: 'string' },
              description: '3 to 6 concrete actions with no leading numbers.',
            },
            estimated_recovery_minutes: { type: 'number' },
          },
          required: [
            'fault_summary',
            'anomaly_type',
            'severity_score',
            'abnormal_parameter',
            'telemetry_history_change',
            'affected_subsystem',
            'affected_subsystems',
            'probable_root_causes',
            'supporting_evidence',
            'uncertainty_confidence',
            'root_cause_explanation',
            'recommended_actions',
            'estimated_recovery_minutes',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Empty diagnostic payload returned by Gemini.');
    }

    const parsed = JSON.parse(rawText) as Partial<DiagnosticResult>;
    const fallback = buildFallbackPlaybook(satellite, telemetryWindow, logs);
    const validSubsystems: SubsystemType[] = [
      'POWER',
      'ADCS',
      'COMMS',
      'THERMAL',
      'PAYLOAD',
      'PROPULSION',
      'SYSTEM',
    ];

    const rawScore = Number(parsed.severity_score ?? fallback.severity_score);
    let normalizedScore = Number.isFinite(rawScore) ? rawScore : fallback.severity_score;
    if (normalizedScore > 0 && normalizedScore <= 10 && satellite.active_fault !== 'NONE') {
      normalizedScore = normalizedScore * 10;
    }
    if (satellite.active_fault !== 'NONE' && normalizedScore < 72) {
      normalizedScore = fallback.severity_score;
    }
    const score = Math.max(0, Math.min(100, Math.round(normalizedScore)));
    const sanitizedSubsystems = Array.isArray(parsed.affected_subsystems)
      ? parsed.affected_subsystems.filter((s): s is SubsystemType => validSubsystems.includes(s))
      : fallback.affected_subsystems;
    const primarySubsystem: SubsystemType =
      parsed.affected_subsystem && validSubsystems.includes(parsed.affected_subsystem)
        ? parsed.affected_subsystem
        : sanitizedSubsystems[0] ?? fallback.affected_subsystem;

    const sanitizedActions = Array.isArray(parsed.recommended_actions)
      ? parsed.recommended_actions
          .map((a) => truncateCleanly(String(a).replace(/^\s*\d+[.)]\s*/, ''), 380))
          .filter(Boolean)
          .slice(0, 8)
      : fallback.recommended_actions;

    const sanitizedCauses =
      Array.isArray(parsed.probable_root_causes) && parsed.probable_root_causes.length > 0
        ? parsed.probable_root_causes.slice(0, 4).map((c, idx) => ({
            rank: Number(c.rank ?? idx + 1),
            cause: truncateCleanly(String(c.cause || 'Unspecified fault hypothesis'), 160),
            rationale: truncateCleanly(String(c.rationale || ''), 280),
          }))
        : fallback.probable_root_causes;

    const sanitizedEvidence =
      Array.isArray(parsed.supporting_evidence) && parsed.supporting_evidence.length > 0
        ? parsed.supporting_evidence.slice(0, 6).map((e) => ({
            source: e.source === 'LOG' ? ('LOG' as const) : ('TELEMETRY' as const),
            timestamp: String(e.timestamp || '').slice(0, 24),
            detail: truncateCleanly(String(e.detail || ''), 200),
          }))
        : fallback.supporting_evidence;

    return {
      fault_summary: truncateCleanly(String(parsed.fault_summary || fallback.fault_summary), 280),
      anomaly_type: String(parsed.anomaly_type || fallback.anomaly_type).slice(0, 96),
      severity_score: score,
      severity_level: severityScoreToLevel(score),
      abnormal_parameter: parsed.abnormal_parameter?.metric
        ? {
            metric: truncateCleanly(String(parsed.abnormal_parameter.metric), 80),
            current_value: truncateCleanly(String(parsed.abnormal_parameter.current_value), 60),
            nominal_range: truncateCleanly(String(parsed.abnormal_parameter.nominal_range), 80),
            deviation: truncateCleanly(String(parsed.abnormal_parameter.deviation), 80),
          }
        : fallback.abnormal_parameter,
      telemetry_history_change: parsed.telemetry_history_change?.summary
        ? {
            summary: truncateCleanly(String(parsed.telemetry_history_change.summary), 160),
            delta_value: truncateCleanly(String(parsed.telemetry_history_change.delta_value), 60),
            window_label: truncateCleanly(String(parsed.telemetry_history_change.window_label), 60),
          }
        : fallback.telemetry_history_change,
      affected_subsystem: primarySubsystem,
      affected_subsystems: sanitizedSubsystems.length > 0 ? sanitizedSubsystems : [primarySubsystem],
      probable_root_causes: sanitizedCauses,
      supporting_evidence: sanitizedEvidence,
      uncertainty_confidence: parsed.uncertainty_confidence?.level
        ? {
            level: String(parsed.uncertainty_confidence.level).slice(0, 40),
            score_pct: Math.max(10, Math.min(99, Math.round(Number(parsed.uncertainty_confidence.score_pct ?? 75)))),
            confirmation_needed: truncateCleanly(String(parsed.uncertainty_confidence.confirmation_needed || ''), 220),
          }
        : fallback.uncertainty_confidence,
      root_cause_explanation: truncateCleanly(
        String(parsed.root_cause_explanation || fallback.root_cause_explanation),
        2800
      ),
      recommended_actions: sanitizedActions.length > 0 ? sanitizedActions : fallback.recommended_actions,
      estimated_recovery_minutes: Math.max(
        0,
        Math.round(Number(parsed.estimated_recovery_minutes ?? fallback.estimated_recovery_minutes))
      ),
      orbital_phase: latestPhase,
      source: 'gemini-helium',
    };
  } catch (err) {
    console.error('Live Gemini diagnostic fell back to deterministic report:', err);
    return buildFallbackPlaybook(
      satellite,
      telemetryWindow,
      logs,
      'Returned structured fallback diagnostic because the live Gemini request timed out or failed.'
    );
  }
}
