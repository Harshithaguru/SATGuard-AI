-- SATGuard AI — PostgreSQL / Supabase Reference Schema & RBAC Policies
-- Note: The live AI Studio application persists data to Firebase Firestore (see firestore.rules & firebase-blueprint.json).
-- Use this SQL DDL with Row Level Security (RLS) if deploying an alternate PostgreSQL / Supabase backend.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE operator_role AS ENUM ('flight_director', 'telemetry_analyst');
CREATE TYPE orbit_type AS ENUM ('LEO', 'GEO', 'MEO', 'SSO');
CREATE TYPE satellite_status AS ENUM ('NOMINAL', 'WARNING', 'CRITICAL', 'RECOVERING');
CREATE TYPE log_severity AS ENUM ('INFO', 'WARN', 'CRITICAL');
CREATE TYPE incident_severity AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE incident_status AS ENUM (
  'OPEN',
  'INVESTIGATING',
  'AWAITING_APPROVAL',
  'RECOVERY_EXECUTED',
  'RESOLVED'
);
CREATE TYPE approval_decision AS ENUM ('APPROVED', 'REJECTED');

CREATE TABLE IF NOT EXISTS satellites (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  orbit_type orbit_type NOT NULL,
  status satellite_status NOT NULL DEFAULT 'NOMINAL',
  altitude_km DOUBLE PRECISION NOT NULL,
  inclination_deg DOUBLE PRECISION NOT NULL,
  battery_v_min DOUBLE PRECISION NOT NULL,
  battery_v_max DOUBLE PRECISION NOT NULL,
  solar_temp_min_c DOUBLE PRECISION NOT NULL,
  solar_temp_max_c DOUBLE PRECISION NOT NULL,
  wheel_vib_max_g DOUBLE PRECISION NOT NULL,
  link_metric_label VARCHAR(40) NOT NULL,
  link_metric_min DOUBLE PRECISION NOT NULL,
  link_metric_max DOUBLE PRECISION NOT NULL,
  uptime_pct DOUBLE PRECISION NOT NULL DEFAULT 99.9,
  signal_latency_ms INTEGER NOT NULL DEFAULT 30,
  health_score DOUBLE PRECISION NOT NULL DEFAULT 98.0,
  active_fault VARCHAR(64) NOT NULL DEFAULT 'NONE',
  mission_role VARCHAR(160) NOT NULL,
  last_contact TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  role operator_role NOT NULL DEFAULT 'telemetry_analyst',
  assigned_satellite_id VARCHAR(64) REFERENCES satellites(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS telemetry_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  satellite_id VARCHAR(64) NOT NULL REFERENCES satellites(id) ON DELETE CASCADE,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  battery_voltage DOUBLE PRECISION NOT NULL,
  solar_array_temp DOUBLE PRECISION NOT NULL,
  reaction_wheel_rpm INTEGER NOT NULL,
  wheel_vibration_g DOUBLE PRECISION NOT NULL,
  signal_strength_dbm DOUBLE PRECISION NOT NULL,
  link_margin_db DOUBLE PRECISION NOT NULL,
  payload_power_kw DOUBLE PRECISION NOT NULL,
  fuel_level_pct DOUBLE PRECISION NOT NULL,
  is_anomaly BOOLEAN NOT NULL DEFAULT FALSE,
  fault_type VARCHAR(64) NOT NULL DEFAULT 'NONE',
  recorded_by UUID REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_sat_time
  ON telemetry_logs (satellite_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS operational_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  satellite_id VARCHAR(64) NOT NULL REFERENCES satellites(id) ON DELETE CASCADE,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  subsystem VARCHAR(32) NOT NULL,
  severity log_severity NOT NULL,
  message TEXT NOT NULL,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_oplogs_sat_time
  ON operational_logs (satellite_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  satellite_id VARCHAR(64) NOT NULL REFERENCES satellites(id) ON DELETE CASCADE,
  anomaly_type VARCHAR(100) NOT NULL,
  severity_level incident_severity NOT NULL DEFAULT 'HIGH',
  severity_score INTEGER NOT NULL CHECK (severity_score BETWEEN 0 AND 100),
  summary VARCHAR(300) NOT NULL,
  ai_explanation TEXT NOT NULL,
  recommended_actions JSONB NOT NULL,
  status incident_status NOT NULL DEFAULT 'OPEN',
  resolution_banner VARCHAR(160) DEFAULT '',
  reviewed_by_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  source VARCHAR(40) NOT NULL DEFAULT 'gemini-helium',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incident_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL,
  message VARCHAR(400) NOT NULL,
  actor_uid UUID REFERENCES profiles(id) ON DELETE SET NULL,
  actor_name VARCHAR(120) NOT NULL,
  actor_role operator_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_diagnostics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  satellite_id VARCHAR(64) NOT NULL REFERENCES satellites(id) ON DELETE CASCADE,
  abnormal_metric VARCHAR(120) NOT NULL,
  deviation VARCHAR(120) NOT NULL,
  history_delta VARCHAR(200) NOT NULL,
  confidence_pct INTEGER NOT NULL CHECK (confidence_pct BETWEEN 0 AND 100),
  uncertainty_note VARCHAR(300) NOT NULL,
  affected_subsystem VARCHAR(32) NOT NULL,
  probable_root_causes JSONB NOT NULL,
  supporting_evidence JSONB NOT NULL,
  source VARCHAR(40) NOT NULL DEFAULT 'gemini-helium',
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  operator_uid UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  operator_name VARCHAR(120) NOT NULL,
  role operator_role NOT NULL CHECK (role = 'flight_director'),
  decision approval_decision NOT NULL,
  comment VARCHAR(300) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security (Supabase RBAC)
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE satellites ENABLE ROW LEVEL SECURITY;
ALTER TABLE telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_diagnostics ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Operators read own profile or Flight Director reads all"
  ON profiles FOR SELECT
  USING (
    auth.uid() = id OR
    EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'flight_director')
  );

CREATE POLICY "Authenticated operators read fleet telemetry"
  ON satellites FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Flight Director mutates satellites"
  ON satellites FOR ALL
  USING (EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'flight_director'));

CREATE POLICY "Flight Director writes approval history"
  ON approval_history FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'flight_director'));

-- Seed Phase 1 Realistic Simulated Satellites
INSERT INTO satellites (
  id, name, orbit_type, status, altitude_km, inclination_deg,
  battery_v_min, battery_v_max, solar_temp_min_c, solar_temp_max_c,
  wheel_vib_max_g, link_metric_label, link_metric_min, link_metric_max,
  uptime_pct, signal_latency_ms, health_score, mission_role
)
VALUES
  ('SAT-ALPHA-01', 'LEO Optical Reconnaissance', 'LEO', 'NOMINAL', 550, 53.2, 26.5, 29.4, -40, 65, 0.15, 'Downlink SNR', 14, 22, 99.94, 28, 97.5, 'LEO Optical Reconnaissance & Tactical Imaging'),
  ('SAT-BETA-04', 'GEO Ka-band Communication', 'GEO', 'NOMINAL', 35786, 0.08, 28.0, 32.0, -120, 85, 0.10, 'Ka-band Link Margin', 18, 28, 99.98, 246, 98.1, 'GEO Ka-Band High-Throughput Communication'),
  ('SAT-GAMMA-07', 'SSO SAR Maritime Monitoring', 'SSO', 'NOMINAL', 680, 98.1, 26.0, 29.8, -50, 70, 0.18, 'SAR RF Power Draw', 1.2, 1.8, 99.89, 41, 96.8, 'Sun-Synchronous SAR Maritime Monitoring')
ON CONFLICT (id) DO NOTHING;
