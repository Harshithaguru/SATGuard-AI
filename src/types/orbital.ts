export type OperatorRole = 'flight_director' | 'telemetry_analyst';

export type OrbitType = 'LEO' | 'GEO' | 'MEO' | 'SSO';

export type SatelliteStatus = 'NOMINAL' | 'WARNING' | 'CRITICAL' | 'RECOVERING';

export type OrbitalPhase = 'SUNLIT' | 'ECLIPSE';

export type SubsystemType = 'POWER' | 'ADCS' | 'COMMS' | 'THERMAL' | 'PAYLOAD' | 'PROPULSION' | 'SYSTEM';

export type TwinSubsystemId = 'BATTERY' | 'SOLAR_PANELS' | 'REACTION_WHEELS' | 'COMMS_ANTENNA';

export type TwinSubsystemState = 'NOMINAL' | 'DEGRADING' | 'CRITICAL';

export type LogSeverity = 'INFO' | 'WARN' | 'CRITICAL';

export type FaultType =
  | 'NONE'
  | 'THERMAL_RUNAWAY'
  | 'BATTERY_DRAIN'
  | 'REACTION_WHEEL_VIBRATION'
  | 'COMMS_BLACKOUT';

export type IncidentSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type IncidentStatus =
  | 'OPEN'
  | 'INVESTIGATING'
  | 'AWAITING_APPROVAL'
  | 'RECOVERY_EXECUTED'
  | 'RESOLVED';

export type ApprovalDecision = 'APPROVED' | 'REJECTED';

export type DiagnosticSource = 'gemini-helium' | 'fallback_playbook';

export interface SatelliteNominalProfile {
  id: string;
  name: string;
  orbit_type: OrbitType;
  altitude_km: number;
  inclination_deg: number;
  mission_role: string;
  battery_v_min: number;
  battery_v_max: number;
  solar_temp_min_c: number;
  solar_temp_max_c: number;
  wheel_vib_max_g: number;
  wheel_rpm_max: number;
  link_metric_label: string;
  link_metric_unit: 'dB' | 'kW';
  link_metric_min: number;
  link_metric_max: number;
  signal_dbm_min: number;
  sar_power_kw_min?: number;
  sar_power_kw_max?: number;
  base_latency_ms: number;
  base_uptime_pct: number;
}

export const SATELLITE_PROFILES: Record<string, SatelliteNominalProfile> = {
  'SAT-ALPHA-01': {
    id: 'SAT-ALPHA-01',
    name: 'LEO Optical Reconnaissance',
    orbit_type: 'LEO',
    altitude_km: 550,
    inclination_deg: 53.2,
    mission_role: 'LEO Optical Reconnaissance & Tactical Imaging',
    battery_v_min: 26.5,
    battery_v_max: 29.4,
    solar_temp_min_c: -40,
    solar_temp_max_c: 65,
    wheel_vib_max_g: 0.15,
    wheel_rpm_max: 5200,
    link_metric_label: 'Downlink SNR',
    link_metric_unit: 'dB',
    link_metric_min: 14,
    link_metric_max: 22,
    signal_dbm_min: -105,
    base_latency_ms: 28,
    base_uptime_pct: 99.94,
  },
  'SAT-BETA-04': {
    id: 'SAT-BETA-04',
    name: 'GEO Ka-band Communication',
    orbit_type: 'GEO',
    altitude_km: 35786,
    inclination_deg: 0.08,
    mission_role: 'GEO Ka-Band High-Throughput Communication',
    battery_v_min: 28.0,
    battery_v_max: 32.0,
    solar_temp_min_c: -120,
    solar_temp_max_c: 85,
    wheel_vib_max_g: 0.1,
    wheel_rpm_max: 4800,
    link_metric_label: 'Ka-band Link Margin',
    link_metric_unit: 'dB',
    link_metric_min: 18,
    link_metric_max: 28,
    signal_dbm_min: -102,
    base_latency_ms: 246,
    base_uptime_pct: 99.98,
  },
  'SAT-GAMMA-07': {
    id: 'SAT-GAMMA-07',
    name: 'SSO SAR Maritime Monitoring',
    orbit_type: 'SSO',
    altitude_km: 680,
    inclination_deg: 98.1,
    mission_role: 'Sun-Synchronous SAR Maritime Monitoring',
    battery_v_min: 26.0,
    battery_v_max: 29.8,
    solar_temp_min_c: -50,
    solar_temp_max_c: 70,
    wheel_vib_max_g: 0.18,
    wheel_rpm_max: 5400,
    link_metric_label: 'SAR RF Power Draw',
    link_metric_unit: 'kW',
    link_metric_min: 1.2,
    link_metric_max: 1.8,
    signal_dbm_min: -105,
    sar_power_kw_min: 1.2,
    sar_power_kw_max: 1.8,
    base_latency_ms: 41,
    base_uptime_pct: 99.89,
  },
};

export interface OperatorProfile {
  id: string;
  full_name: string;
  email: string;
  role: OperatorRole;
  assigned_satellite_id: string;
  created_at: string;
  updated_at: string;
}

export interface TelemetryPoint {
  id: string;
  satellite_id: string;
  timestamp: string;
  battery_voltage: number;
  solar_array_temp: number;
  reaction_wheel_rpm: number;
  wheel_vibration_g: number;
  signal_strength_dbm: number;
  link_margin_db: number;
  payload_power_kw: number;
  fuel_level_pct: number;
  signal_latency_ms: number;
  orbital_phase?: OrbitalPhase;
  is_anomaly: boolean;
  fault_type: FaultType;
}

export interface OperationalLogEntry {
  id: string;
  satellite_id: string;
  timestamp: string;
  subsystem: SubsystemType;
  severity: LogSeverity;
  message: string;
  source?: 'live' | 'persisted';
}

export interface SatelliteState {
  id: string;
  fleet_id: 'orbitalguard-main';
  name: string;
  orbit_type: OrbitType;
  status: SatelliteStatus;
  last_contact: string;
  altitude_km: number;
  inclination_deg: number;
  uptime_pct: number;
  signal_latency_ms: number;
  health_score: number;
  active_fault: FaultType;
  mission_role: string;
  fuel_level_pct: number;
  orbital_phase?: OrbitalPhase;
  latest: TelemetryPoint;
  history: TelemetryPoint[];
}

export interface DiagnosticAbnormalParameter {
  metric: string;
  current_value: string;
  nominal_range: string;
  deviation: string;
}

export interface DiagnosticHistoryChange {
  summary: string;
  delta_value: string;
  window_label: string;
}

export interface DiagnosticRootCause {
  rank: number;
  cause: string;
  rationale: string;
}

export interface DiagnosticEvidenceItem {
  source: 'TELEMETRY' | 'LOG';
  timestamp: string;
  detail: string;
}

export interface DiagnosticUncertainty {
  level: string;
  score_pct: number;
  confirmation_needed: string;
}

export interface DiagnosticResult {
  fault_summary: string;
  anomaly_type: string;
  severity_score: number;
  severity_level: IncidentSeverity;
  abnormal_parameter: DiagnosticAbnormalParameter;
  telemetry_history_change: DiagnosticHistoryChange;
  affected_subsystem: SubsystemType;
  affected_subsystems: SubsystemType[];
  probable_root_causes: DiagnosticRootCause[];
  supporting_evidence: DiagnosticEvidenceItem[];
  uncertainty_confidence: DiagnosticUncertainty;
  root_cause_explanation: string;
  recommended_actions: string[];
  estimated_recovery_minutes: number;
  orbital_phase?: OrbitalPhase;
  source: DiagnosticSource;
  model_note?: string;
}

export interface PredictiveAlert {
  id: string;
  satellite_id: string;
  subsystem: SubsystemType;
  metric: string;
  current_value: number;
  threshold_value: number;
  unit: string;
  slope_per_hour: number;
  moving_avg: number;
  estimated_time_to_threshold: string;
  ett_minutes: number | null;
  status: 'WATCH' | 'DEGRADING' | 'BREACHED' | 'STABLE';
  message: string;
  recommended_action: string;
}

export interface TwinSubsystemSnapshot {
  id: TwinSubsystemId;
  label: string;
  subsystem: SubsystemType;
  state: TwinSubsystemState;
  headline_metric: string;
  nominal_range: string;
  summary: string;
  details: Array<{ label: string; value: string }>;
}

export interface IncidentEventEntry {
  id: string;
  incident_id: string;
  fleet_id: 'orbitalguard-main';
  event_type:
    | 'DETECTED'
    | 'DIAGNOSTIC_RUN'
    | 'PLAYBOOK_GENERATED'
    | 'APPROVAL_RECORDED'
    | 'RECOVERY_EXECUTED'
    | 'RESOLVED'
    | 'NOTE';
  message: string;
  actor_name: string;
  actor_uid: string;
  actor_role: OperatorRole;
  created_at: string;
}

export interface ApprovalHistoryEntry {
  id: string;
  incident_id: string;
  fleet_id: 'orbitalguard-main';
  operator_name: string;
  operator_uid: string;
  role: OperatorRole;
  decision: ApprovalDecision;
  comment: string;
  created_at: string;
}

export interface TelemetryComparisonPoint {
  step: string;
  before_battery_v: number;
  after_battery_v: number;
  before_temp_c: number;
  after_temp_c: number;
  before_wheel_g: number;
  after_wheel_g: number;
  before_link_db: number;
  after_link_db: number;
}

export interface SavedAiIncident {
  id: string;
  fleet_id: 'orbitalguard-main';
  satellite_id: string;
  anomaly_type: string;
  severity_score: number;
  severity_level: IncidentSeverity;
  summary: string;
  ai_explanation: string;
  recommended_actions: string[];
  status: IncidentStatus;
  reviewed_by_user_id: string;
  reviewed_by_name: string;
  source: DiagnosticSource;
  diagnostic?: DiagnosticResult | null;
  timeline?: IncidentEventEntry[];
  approvals?: ApprovalHistoryEntry[];
  before_window?: TelemetryPoint[];
  after_window?: TelemetryPoint[];
  resolution_banner?: string;
  created_at: string;
  updated_at: string;
}

export interface FleetSnapshotPayload {
  satellites: SatelliteState[];
  logs: OperationalLogEntry[];
  server_time: string;
  connected_clients: number;
}

export interface SseTelemetryEvent {
  type: 'init' | 'tick' | 'log' | 'fault' | 'recovery' | 'presence' | 'reset';
  server_time: string;
  connected_clients: number;
  satellites?: SatelliteState[];
  ticks?: Record<string, TelemetryPoint>;
  satellite_summary?: Array<{
    id: string;
    status: SatelliteStatus;
    health_score: number;
    signal_latency_ms: number;
    uptime_pct: number;
    active_fault: FaultType;
    last_contact: string;
    fuel_level_pct: number;
    orbital_phase?: OrbitalPhase;
  }>;
  log?: OperationalLogEntry;
  logs?: OperationalLogEntry[];
  fault_info?: {
    satellite_id: string;
    fault_type: FaultType;
    triggered_by: string;
  };
}

export const FLEET_ID = 'orbitalguard-main' as const;

export const FAULT_CATALOG: Array<{
  type: Exclude<FaultType, 'NONE'>;
  label: string;
  subsystem: SubsystemType;
  shortDesc: string;
  thresholdHint: string;
}> = [
  {
    type: 'BATTERY_DRAIN',
    label: 'Battery Drain',
    subsystem: 'POWER',
    shortDesc: 'Unscheduled parasitic load drops primary bus voltage below nominal floor.',
    thresholdHint: 'Below nominal min V',
  },
  {
    type: 'THERMAL_RUNAWAY',
    label: 'Thermal Runaway',
    subsystem: 'THERMAL',
    shortDesc: 'Solar array and battery bus temperature spike above operating ceiling.',
    thresholdHint: 'Above nominal max °C',
  },
  {
    type: 'REACTION_WHEEL_VIBRATION',
    label: 'Reaction Wheel Vibration',
    subsystem: 'ADCS',
    shortDesc: 'Bearing wear oscillation elevates wheel vibration (g) and RPM.',
    thresholdHint: 'Above max g limit',
  },
  {
    type: 'COMMS_BLACKOUT',
    label: 'Comms Blackout',
    subsystem: 'COMMS',
    shortDesc: 'RF downlink attenuation collapses SNR/link margin with high latency.',
    thresholdHint: 'Link loss threshold',
  },
];

export function getSatelliteProfile(satelliteId: string): SatelliteNominalProfile {
  return SATELLITE_PROFILES[satelliteId] ?? SATELLITE_PROFILES['SAT-ALPHA-01'];
}

export function severityScoreToLevel(score: number): IncidentSeverity {
  if (score >= 80) return 'CRITICAL';
  if (score >= 60) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

export const INCIDENT_STATUS_FLOW: readonly IncidentStatus[] = [
  'OPEN',
  'INVESTIGATING',
  'AWAITING_APPROVAL',
  'RECOVERY_EXECUTED',
  'RESOLVED',
] as const;

export const ALLOWED_INCIDENT_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  OPEN: ['INVESTIGATING', 'AWAITING_APPROVAL', 'RECOVERY_EXECUTED', 'RESOLVED'],
  INVESTIGATING: ['AWAITING_APPROVAL', 'RECOVERY_EXECUTED', 'RESOLVED'],
  AWAITING_APPROVAL: ['INVESTIGATING', 'RECOVERY_EXECUTED', 'RESOLVED'],
  RECOVERY_EXECUTED: ['RESOLVED'],
  RESOLVED: ['OPEN'],
};

export function isValidIncidentTransition(from: IncidentStatus, to: IncidentStatus): boolean {
  if (from === to) return true;
  return ALLOWED_INCIDENT_TRANSITIONS[from].includes(to);
}

export function getAiEngineBadgeLabel(source: DiagnosticSource): string {
  return source === 'gemini-helium'
    ? 'Engine: Gemini AI'
    : 'Engine: Deterministic Playbook (Fallback)';
}

