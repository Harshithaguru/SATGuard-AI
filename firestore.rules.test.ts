/**
 * Security Rules Verification Suite (Reference)
 * Documents assertions matching security_spec.md "Dirty Dozen" adversarial payloads.
 * Run against Firebase Local Emulator with @firebase/rules-unit-testing when configured locally.
 */

export interface RuleTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: 'analyst' | 'unverified_spoof' | 'flight_director';
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const dirtyDozenCases: RuleTestCase[] = [
  {
    id: 1,
    name: 'Analyst self-assigns flight_director role on create',
    collection: '/users/analyst-1',
    operation: 'create',
    actor: 'analyst',
    payload: {
      id: 'analyst-1',
      full_name: 'Alex Rivera',
      email: 'alex@orbital.example',
      role: 'flight_director',
      assigned_satellite_id: 'SAT-ALPHA-01',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Analyst escalates own role on update',
    collection: '/users/analyst-1',
    operation: 'update',
    actor: 'analyst',
    payload: { role: 'flight_director' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Analyst reads another operator profile (PII leak)',
    collection: '/users/director-1',
    operation: 'get',
    actor: 'analyst',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Analyst lists all operator profiles',
    collection: '/users',
    operation: 'list',
    actor: 'analyst',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified spoofed admin email creates satellite',
    collection: '/satellites/SAT-FAKE-01',
    operation: 'create',
    actor: 'unverified_spoof',
    payload: { id: 'SAT-FAKE-01', fleet_id: 'orbitalguard-main' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injected on ai_incidents create',
    collection: '/ai_incidents/inc-shadow',
    operation: 'create',
    actor: 'analyst',
    payload: { isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned incident referencing non-existent satellite',
    collection: '/ai_incidents/inc-orphan',
    operation: 'create',
    actor: 'analyst',
    payload: { satellite_id: 'SAT-GHOST-99' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Identity spoofing on operational_logs created_by',
    collection: '/operational_logs/log-spoof',
    operation: 'create',
    actor: 'analyst',
    payload: { created_by: 'director-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Forged client timestamp on ai_incidents create',
    collection: '/ai_incidents/inc-time',
    operation: 'create',
    actor: 'analyst',
    payload: { created_at: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Analyst reopens RESOLVED incident (terminal state lock)',
    collection: '/ai_incidents/inc-resolved',
    operation: 'update',
    actor: 'analyst',
    payload: { status: 'OPEN' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unbounded recommended_actions array (>10 items)',
    collection: '/ai_incidents/inc-flood',
    operation: 'create',
    actor: 'analyst',
    payload: { recommended_actions: Array.from({ length: 20 }, (_, i) => `Step ${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'ID poisoning with oversized satellite ID',
    collection: `/satellites/${'A'.repeat(200)}`,
    operation: 'create',
    actor: 'flight_director',
    expected: 'PERMISSION_DENIED',
  },
];
