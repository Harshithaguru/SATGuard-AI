import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePredictiveMaintenance,
  buildDigitalTwinSubsystems,
  computeMovingAverage,
  computeSlopePerHour,
  formatEtt,
  telemetryHistoryToCsv,
} from './predictiveEngine';
import { getSatelliteProfile, type SatelliteState, type TelemetryPoint } from '../types/orbital';

function makePoint(idx: number, overrides: Partial<TelemetryPoint> = {}): TelemetryPoint {
  const baseMs = Date.parse('2026-12-25T00:00:00.000Z');
  return {
    id: `tlm-${idx}`,
    satellite_id: 'SAT-ALPHA-01',
    timestamp: new Date(baseMs + idx * 10 * 60_000).toISOString(), // 10-min intervals
    battery_voltage: 28.0,
    solar_array_temp: 22.0,
    reaction_wheel_rpm: 3100,
    wheel_vibration_g: 0.06,
    signal_strength_dbm: -74.0,
    link_margin_db: 18.0,
    payload_power_kw: 0.65,
    fuel_level_pct: 84.0,
    signal_latency_ms: 28,
    is_anomaly: false,
    fault_type: 'NONE',
    ...overrides,
  };
}

test('computeSlopePerHour calculates positive linear trend accurately', () => {
  const baseMs = Date.parse('2026-12-25T00:00:00.000Z');
  const pts = [0, 1, 2, 3].map((h) => ({
    tMs: baseMs + h * 3_600_000,
    y: 0.05 + h * 0.012,
  }));
  const slope = computeSlopePerHour(pts);
  assert.ok(Math.abs(slope - 0.012) < 0.0001, `Expected slope ~0.012, got ${slope}`);
});

test('computeMovingAverage averages trailing window', () => {
  assert.equal(computeMovingAverage([1, 2, 3, 4, 5, 6], 3), 5);
  assert.equal(computeMovingAverage([], 3), 0);
});

test('formatEtt renders clear human-readable windows', () => {
  assert.equal(formatEtt(null), 'Stable (>24 h)');
  assert.equal(formatEtt(0), 'Breached now');
  assert.equal(formatEtt(24.4), '24 min');
  assert.equal(formatEtt(150), '2.5 h');
});

test('analyzePredictiveMaintenance detects rising reaction wheel vibration before threshold breach', () => {
  const history = Array.from({ length: 12 }, (_, i) =>
    makePoint(i, { wheel_vibration_g: 0.08 + i * 0.005 }) // +0.030 g/hr
  );
  const sat: Pick<SatelliteState, 'id' | 'history' | 'latest'> = {
    id: 'SAT-ALPHA-01',
    history,
    latest: history[history.length - 1],
  };

  const alerts = analyzePredictiveMaintenance(sat);
  const adcs = alerts.find((a) => a.subsystem === 'ADCS');
  assert.ok(adcs, 'Expected ADCS alert');
  assert.equal(adcs.status, 'DEGRADING');
  assert.ok(adcs.slope_per_hour > 0.02);
  assert.ok(adcs.ett_minutes !== null && adcs.ett_minutes > 0);
});

test('buildDigitalTwinSubsystems flags critical Battery during battery drain fault', () => {
  const latest = makePoint(10, { battery_voltage: 21.8, is_anomaly: true, fault_type: 'BATTERY_DRAIN' });
  const sat: SatelliteState = {
    id: 'SAT-ALPHA-01',
    fleet_id: 'orbitalguard-main',
    name: getSatelliteProfile('SAT-ALPHA-01').name,
    orbit_type: 'LEO',
    status: 'CRITICAL',
    last_contact: latest.timestamp,
    altitude_km: 550,
    inclination_deg: 53.2,
    uptime_pct: 99.6,
    signal_latency_ms: 28,
    health_score: 52,
    active_fault: 'BATTERY_DRAIN',
    mission_role: 'LEO Optical Reconnaissance',
    fuel_level_pct: 84,
    latest,
    history: [latest],
  };
  const twin = buildDigitalTwinSubsystems(sat);
  const battery = twin.find((s) => s.id === 'BATTERY');
  const comms = twin.find((s) => s.id === 'COMMS_ANTENNA');
  assert.equal(battery?.state, 'CRITICAL');
  assert.equal(comms?.state, 'NOMINAL');
});

test('telemetryHistoryToCsv stamps SIMULATED TELEMETRY banner', () => {
  const latest = makePoint(1);
  const sat: SatelliteState = {
    id: 'SAT-GAMMA-07',
    fleet_id: 'orbitalguard-main',
    name: getSatelliteProfile('SAT-GAMMA-07').name,
    orbit_type: 'SSO',
    status: 'NOMINAL',
    last_contact: latest.timestamp,
    altitude_km: 680,
    inclination_deg: 98.1,
    uptime_pct: 99.89,
    signal_latency_ms: 41,
    health_score: 97,
    active_fault: 'NONE',
    mission_role: 'SSO SAR Maritime Monitoring',
    fuel_level_pct: 76.4,
    latest,
    history: [latest],
  };
  const csv = telemetryHistoryToCsv(sat);
  assert.ok(csv.startsWith('# SIMULATED TELEMETRY'));
  assert.ok(csv.includes('wheel_vibration_g'));
});
