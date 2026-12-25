import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from './firebase.ts';
import {
  isOfflineError,
  markWebChannelOffline,
  restCommitWrites,
  restDeleteDoc,
  restGetDoc,
  restRunQuery,
  shouldPreferRest,
} from './firestoreRest.ts';
import {
  FLEET_ID,
  severityScoreToLevel,
  type ApprovalDecision,
  type ApprovalHistoryEntry,
  type DiagnosticResult,
  type IncidentEventEntry,
  type IncidentSeverity,
  type IncidentStatus,
  type OperationalLogEntry,
  type OperatorProfile,
  type OperatorRole,
  type SatelliteState,
  type SavedAiIncident,
  type TelemetryPoint,
} from '../types/orbital.ts';

const READ_FALLBACK_TIMEOUT_MS = 5500;

async function raceReadTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error('Cloud Firestore backend timed out'), { code: 'unavailable' })),
          READ_FALLBACK_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withRestFallback<T>(
  operationType: OperationType,
  path: string,
  sdkFn: () => Promise<T>,
  restFn: () => Promise<T>
): Promise<T> {
  if (shouldPreferRest()) {
    try {
      return await restFn();
    } catch (restError) {
      handleFirestoreError(restError, operationType, path);
    }
  }

  const isRead = operationType === OperationType.GET || operationType === OperationType.LIST;

  try {
    return isRead ? await raceReadTimeout(sdkFn()) : await sdkFn();
  } catch (error) {
    if (isOfflineError(error)) {
      markWebChannelOffline();
      try {
        return await restFn();
      } catch (restError) {
        handleFirestoreError(restError, operationType, path);
      }
    }
    handleFirestoreError(error, operationType, path);
  }
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeId(value: string, maxLen = 64): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen) || 'SAT-ALPHA-01';
}

function normalizeIncidentStatus(raw: unknown): IncidentStatus {
  const val = String(raw || 'OPEN');
  if (
    val === 'INVESTIGATING' ||
    val === 'AWAITING_APPROVAL' ||
    val === 'RECOVERY_EXECUTED' ||
    val === 'RESOLVED'
  ) {
    return val;
  }
  return 'OPEN';
}

function mapOperator(d: Record<string, unknown>): OperatorProfile {
  return {
    id: String(d.id),
    full_name: String(d.full_name),
    email: String(d.email),
    role: d.role === 'flight_director' ? 'flight_director' : 'telemetry_analyst',
    assigned_satellite_id: String(d.assigned_satellite_id || 'SAT-ALPHA-01'),
    created_at: toIso(d.created_at),
    updated_at: toIso(d.updated_at),
  };
}

function mapIncident(d: Record<string, unknown>): SavedAiIncident {
  const score = Number(d.severity_score ?? 50);
  const sev = String(d.severity_level || severityScoreToLevel(score)) as IncidentSeverity;
  return {
    id: String(d.id),
    fleet_id: FLEET_ID,
    satellite_id: String(d.satellite_id),
    anomaly_type: String(d.anomaly_type),
    severity_score: score,
    severity_level:
      sev === 'LOW' || sev === 'MEDIUM' || sev === 'HIGH' || sev === 'CRITICAL'
        ? sev
        : severityScoreToLevel(score),
    summary: String(d.summary),
    ai_explanation: String(d.ai_explanation),
    recommended_actions: Array.isArray(d.recommended_actions)
      ? d.recommended_actions.map((item: unknown) => String(item))
      : [],
    status: normalizeIncidentStatus(d.status),
    reviewed_by_user_id: String(d.reviewed_by_user_id),
    reviewed_by_name: String(d.reviewed_by_name),
    source: d.source === 'gemini-helium' ? 'gemini-helium' : 'fallback_playbook',
    resolution_banner: d.resolution_banner ? String(d.resolution_banner) : '',
    created_at: toIso(d.created_at),
    updated_at: toIso(d.updated_at),
  };
}

export async function getOperatorProfile(uid: string): Promise<OperatorProfile | null> {
  const path = `users/${uid}`;
  return withRestFallback(
    OperationType.GET,
    path,
    async () => {
      const snap = await getDoc(doc(db, 'users', uid));
      return snap.exists() ? mapOperator(snap.data()) : null;
    },
    async () => {
      const restDoc = await restGetDoc(path);
      return restDoc ? mapOperator(restDoc) : null;
    }
  );
}

export async function createOperatorProfile(params: {
  uid: string;
  fullName: string;
  email: string;
  emailVerified: boolean;
  assignedSatelliteId?: string;
}): Promise<OperatorProfile> {
  // firestore.rules enforces incoming().role == 'telemetry_analyst' on self-create
  // so no client can self-escalate on signup. Flight Director elevation happens
  // via Firestore backend promotion (or VITE_DEFAULT_DIRECTOR_EMAIL hint for read-only UI).
  const role: OperatorRole = 'telemetry_analyst';

  const rawName = params.fullName.trim();
  const safeName = rawName.length >= 2 ? rawName.slice(0, 118) : 'Orbital Operator';
  const assignedSat = sanitizeId(params.assignedSatelliteId || 'SAT-ALPHA-01', 64);
  const path = `users/${params.uid}`;

  const baseFields = {
    id: params.uid,
    full_name: safeName,
    email: params.email.slice(0, 160),
    role,
    assigned_satellite_id: assignedSat,
  };

  await withRestFallback(
    OperationType.CREATE,
    path,
    async () => {
      await setDoc(doc(db, 'users', params.uid), {
        ...baseFields,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields: baseFields,
          serverTimeFields: ['created_at', 'updated_at'],
        },
      ]);
    }
  );

  const now = new Date().toISOString();
  return {
    ...baseFields,
    created_at: now,
    updated_at: now,
  };
}

export async function updateOwnOperatorProfile(
  uid: string,
  updates: { full_name: string; assigned_satellite_id: string }
): Promise<void> {
  const path = `users/${uid}`;
  const fields = {
    full_name: updates.full_name.trim().slice(0, 118),
    assigned_satellite_id: sanitizeId(updates.assigned_satellite_id, 64),
  };

  await withRestFallback(
    OperationType.UPDATE,
    path,
    async () => {
      await updateDoc(doc(db, 'users', uid), {
        ...fields,
        updated_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields,
          updateMaskFields: ['full_name', 'assigned_satellite_id'],
          serverTimeFields: ['updated_at'],
        },
      ]);
    }
  );
}

export async function listAllOperators(): Promise<OperatorProfile[]> {
  const path = 'users';
  return withRestFallback(
    OperationType.LIST,
    path,
    async () => {
      const q = query(collection(db, path), limit(50));
      const snap = await getDocs(q);
      return snap.docs.map((docSnap) => mapOperator(docSnap.data()));
    },
    async () => {
      const rows = await restRunQuery({
        from: [{ collectionId: path }],
        limit: 50,
      });
      return rows.map((row) => mapOperator(row.data));
    }
  );
}

export async function updateOperatorByDirector(
  targetUid: string,
  updates: { full_name: string; role: OperatorRole; assigned_satellite_id: string }
): Promise<void> {
  const path = `users/${targetUid}`;
  const fields = {
    full_name: updates.full_name.trim().slice(0, 118),
    role: updates.role,
    assigned_satellite_id: sanitizeId(updates.assigned_satellite_id, 64),
  };

  await withRestFallback(
    OperationType.UPDATE,
    path,
    async () => {
      await updateDoc(doc(db, 'users', targetUid), {
        ...fields,
        updated_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields,
          updateMaskFields: ['full_name', 'role', 'assigned_satellite_id'],
          serverTimeFields: ['updated_at'],
        },
      ]);
    }
  );
}

export async function listPersistedSatellites(): Promise<string[]> {
  const path = 'satellites';
  return withRestFallback(
    OperationType.LIST,
    path,
    async () => {
      const q = query(collection(db, path), where('fleet_id', '==', FLEET_ID), limit(20));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.id);
    },
    async () => {
      const rows = await restRunQuery({
        from: [{ collectionId: path }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'fleet_id' },
            op: 'EQUAL',
            value: { stringValue: FLEET_ID },
          },
        },
        limit: 20,
      });
      return rows.map((r) => r.id);
    }
  );
}

export async function seedFleetSatellites(satellites: SatelliteState[]): Promise<void> {
  const path = 'satellites';
  const prepared = satellites.slice(0, 10).map((sat) => {
    const satId = sanitizeId(sat.id, 64);
    return {
      satId,
      fields: {
        id: satId,
        fleet_id: FLEET_ID,
        name: sat.name.slice(0, 120),
        orbit_type: sat.orbit_type,
        status: sat.status,
        altitude_km: Math.max(100, Math.min(50000, sat.altitude_km)),
        inclination_deg: Math.max(0, Math.min(180, sat.inclination_deg)),
        uptime_pct: Math.max(0, Math.min(100, sat.uptime_pct)),
        signal_latency_ms: Math.max(0, Math.min(5000, sat.signal_latency_ms)),
        health_score: Math.max(0, Math.min(100, sat.health_score)),
        active_fault: String(sat.active_fault || 'NONE').slice(0, 64),
        mission_role: sat.mission_role.slice(0, 160),
      },
    };
  });

  await withRestFallback(
    OperationType.WRITE,
    path,
    async () => {
      const batch = writeBatch(db);
      for (const item of prepared) {
        batch.set(doc(db, 'satellites', item.satId), {
          ...item.fields,
          last_contact: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    },
    async () => {
      await restCommitWrites(
        prepared.map((item) => ({
          relativePath: `satellites/${item.satId}`,
          fields: item.fields,
          serverTimeFields: ['last_contact', 'updated_at'],
        }))
      );
    }
  );
}

export async function syncSatelliteStatus(sat: SatelliteState): Promise<void> {
  const satId = sanitizeId(sat.id, 64);
  const path = `satellites/${satId}`;
  const fields = {
    status: sat.status,
    uptime_pct: Math.max(0, Math.min(100, sat.uptime_pct)),
    signal_latency_ms: Math.max(0, Math.min(5000, sat.signal_latency_ms)),
    health_score: Math.max(0, Math.min(100, sat.health_score)),
    active_fault: String(sat.active_fault || 'NONE').slice(0, 64),
  };

  await withRestFallback(
    OperationType.UPDATE,
    path,
    async () => {
      await updateDoc(doc(db, 'satellites', satId), {
        ...fields,
        last_contact: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields,
          updateMaskFields: ['status', 'uptime_pct', 'signal_latency_ms', 'health_score', 'active_fault'],
          serverTimeFields: ['last_contact', 'updated_at'],
        },
      ]);
    }
  );
}

export async function persistTelemetrySnapshot(
  point: TelemetryPoint,
  recordedByUid: string
): Promise<string> {
  const id = makeDocId('tlm');
  const path = `telemetry_logs/${id}`;
  const fields = {
    id,
    fleet_id: FLEET_ID,
    satellite_id: sanitizeId(point.satellite_id, 64),
    battery_voltage: Math.max(0, Math.min(60, point.battery_voltage)),
    solar_array_temp: Math.max(-200, Math.min(300, point.solar_array_temp)),
    reaction_wheel_rpm: Math.max(0, Math.min(15000, point.reaction_wheel_rpm)),
    signal_strength_dbm: Math.max(-180, Math.min(0, point.signal_strength_dbm)),
    fuel_level_pct: Math.max(0, Math.min(100, point.fuel_level_pct)),
    is_anomaly: Boolean(point.is_anomaly),
    fault_type: String(point.fault_type || 'NONE').slice(0, 64),
    recorded_by: recordedByUid,
  };

  await withRestFallback(
    OperationType.CREATE,
    path,
    async () => {
      await setDoc(doc(db, 'telemetry_logs', id), {
        ...fields,
        timestamp: serverTimestamp(),
        created_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields,
          serverTimeFields: ['timestamp', 'created_at'],
        },
      ]);
    }
  );
  return id;
}

export async function persistOperationalLog(
  entry: OperationalLogEntry,
  createdByUid: string
): Promise<string> {
  const id = makeDocId('oplog');
  const path = `operational_logs/${id}`;
  const fields = {
    id,
    fleet_id: FLEET_ID,
    satellite_id: sanitizeId(entry.satellite_id, 64),
    subsystem: entry.subsystem,
    severity: entry.severity,
    message: entry.message.slice(0, 490),
    created_by: createdByUid,
  };

  await withRestFallback(
    OperationType.CREATE,
    path,
    async () => {
      await setDoc(doc(db, 'operational_logs', id), {
        ...fields,
        timestamp: serverTimestamp(),
        created_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields,
          serverTimeFields: ['timestamp', 'created_at'],
        },
      ]);
    }
  );
  return id;
}

export async function listPersistedOperationalLogs(): Promise<OperationalLogEntry[]> {
  const path = 'operational_logs';
  return withRestFallback(
    OperationType.LIST,
    path,
    async () => {
      const q = query(collection(db, path), where('fleet_id', '==', FLEET_ID), limit(40));
      const snap = await getDocs(q);
      return snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            satellite_id: String(d.satellite_id),
            timestamp: toIso(d.timestamp),
            subsystem: d.subsystem,
            severity: d.severity,
            message: String(d.message),
            source: 'persisted' as const,
          };
        })
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    },
    async () => {
      const rows = await restRunQuery({
        from: [{ collectionId: path }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'fleet_id' },
            op: 'EQUAL',
            value: { stringValue: FLEET_ID },
          },
        },
        limit: 40,
      });
      return rows
        .map((r) => ({
          id: String(r.data.id),
          satellite_id: String(r.data.satellite_id),
          timestamp: toIso(r.data.timestamp),
          subsystem: r.data.subsystem as OperationalLogEntry['subsystem'],
          severity: r.data.severity as OperationalLogEntry['severity'],
          message: String(r.data.message),
          source: 'persisted' as const,
        }))
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    }
  );
}

export async function saveAiIncident(params: {
  satelliteId: string;
  diagnostic: DiagnosticResult;
  status: IncidentStatus;
  reviewerUid: string;
  reviewerName: string;
  resolutionBanner?: string;
}): Promise<SavedAiIncident> {
  const id = makeDocId('inc');
  const path = `ai_incidents/${id}`;
  const actions = params.diagnostic.recommended_actions
    .map((a) => a.trim().slice(0, 390))
    .filter(Boolean)
    .slice(0, 10);

  if (actions.length === 0) {
    actions.push('Monitor subsystem telemetry through the next orbital pass.');
  }

  const score = Math.max(0, Math.min(100, Math.round(params.diagnostic.severity_score)));
  const severityLevel = params.diagnostic.severity_level || severityScoreToLevel(score);

  const baseFields = {
    id,
    fleet_id: FLEET_ID,
    satellite_id: sanitizeId(params.satelliteId, 64),
    anomaly_type: params.diagnostic.anomaly_type.slice(0, 98),
    severity_level: severityLevel,
    severity_score: score,
    summary: params.diagnostic.fault_summary.slice(0, 295),
    ai_explanation: params.diagnostic.root_cause_explanation.slice(0, 2950),
    recommended_actions: actions,
    status: params.status,
    reviewed_by_user_id: params.reviewerUid,
    reviewed_by_name: params.reviewerName.slice(0, 118),
    source: params.diagnostic.source,
    resolution_banner: (params.resolutionBanner || '').slice(0, 155),
  };

  await withRestFallback(
    OperationType.CREATE,
    path,
    async () => {
      await setDoc(doc(db, 'ai_incidents', id), {
        ...baseFields,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields: baseFields,
          serverTimeFields: ['created_at', 'updated_at'],
        },
      ]);
    }
  );

  // Also persist structured diagnostic record to /ai_diagnostics
  const diagId = makeDocId('diag');
  const diagFields = {
    id: diagId,
    incident_id: id,
    fleet_id: FLEET_ID,
    satellite_id: sanitizeId(params.satelliteId, 64),
    abnormal_metric: params.diagnostic.abnormal_parameter.metric.slice(0, 118),
    deviation: params.diagnostic.abnormal_parameter.deviation.slice(0, 118),
    history_delta: params.diagnostic.telemetry_history_change.summary.slice(0, 195),
    confidence_pct: Math.max(0, Math.min(100, Math.round(params.diagnostic.uncertainty_confidence.score_pct))),
    uncertainty_note: params.diagnostic.uncertainty_confidence.confirmation_needed.slice(0, 295),
    affected_subsystem: params.diagnostic.affected_subsystem,
    root_cause_summary: params.diagnostic.root_cause_explanation.slice(0, 1190),
    created_by: params.reviewerUid,
    source: params.diagnostic.source,
  };
  await withRestFallback(
    OperationType.CREATE,
    `ai_diagnostics/${diagId}`,
    async () => {
      await setDoc(doc(db, 'ai_diagnostics', diagId), {
        ...diagFields,
        created_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: `ai_diagnostics/${diagId}`,
          fields: diagFields,
          serverTimeFields: ['created_at'],
        },
      ]);
    }
  ).catch((e) => console.error('Diagnostic archive warning:', e));

  const now = new Date().toISOString();
  return {
    ...baseFields,
    diagnostic: params.diagnostic,
    timeline: [],
    approvals: [],
    created_at: now,
    updated_at: now,
  };
}

export async function recordIncidentEvent(params: {
  incidentId: string;
  eventType: IncidentEventEntry['event_type'];
  message: string;
  actorName: string;
  actorUid: string;
  actorRole: OperatorRole;
}): Promise<IncidentEventEntry> {
  const id = makeDocId('evt');
  const path = `incident_events/${id}`;
  const baseFields = {
    id,
    incident_id: sanitizeId(params.incidentId, 128),
    fleet_id: FLEET_ID,
    event_type: params.eventType,
    message: params.message.slice(0, 395),
    actor_name: params.actorName.slice(0, 118),
    actor_uid: params.actorUid,
    actor_role: params.actorRole,
  };

  await withRestFallback(
    OperationType.CREATE,
    path,
    async () => {
      await setDoc(doc(db, 'incident_events', id), {
        ...baseFields,
        created_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields: baseFields,
          serverTimeFields: ['created_at'],
        },
      ]);
    }
  );

  return { ...baseFields, created_at: new Date().toISOString() };
}

export async function recordApprovalHistory(params: {
  incidentId: string;
  operatorName: string;
  operatorUid: string;
  decision: ApprovalDecision;
  comment: string;
}): Promise<ApprovalHistoryEntry> {
  const id = makeDocId('apr');
  const path = `approval_history/${id}`;
  const baseFields = {
    id,
    incident_id: sanitizeId(params.incidentId, 128),
    fleet_id: FLEET_ID,
    operator_name: params.operatorName.slice(0, 118),
    operator_uid: params.operatorUid,
    role: 'flight_director' as const,
    decision: params.decision,
    comment: params.comment.slice(0, 295),
  };

  await withRestFallback(
    OperationType.CREATE,
    path,
    async () => {
      await setDoc(doc(db, 'approval_history', id), {
        ...baseFields,
        created_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields: baseFields,
          serverTimeFields: ['created_at'],
        },
      ]);
    }
  );

  return { ...baseFields, created_at: new Date().toISOString() };
}

export async function listAiIncidents(): Promise<SavedAiIncident[]> {
  const path = 'ai_incidents';
  const [incidents, events, approvals] = await Promise.all([
    withRestFallback(
      OperationType.LIST,
      path,
      async () => {
        const q = query(collection(db, path), where('fleet_id', '==', FLEET_ID), limit(50));
        const snap = await getDocs(q);
        return snap.docs.map((docSnap) => mapIncident(docSnap.data()));
      },
      async () => {
        const rows = await restRunQuery({
          from: [{ collectionId: path }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'fleet_id' },
              op: 'EQUAL',
              value: { stringValue: FLEET_ID },
            },
          },
          limit: 50,
        });
        return rows.map((r) => mapIncident(r.data));
      }
    ),
    withRestFallback(
      OperationType.LIST,
      'incident_events',
      async () => {
        const snap = await getDocs(
          query(collection(db, 'incident_events'), where('fleet_id', '==', FLEET_ID), limit(120))
        );
        return snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id),
            incident_id: String(data.incident_id),
            fleet_id: FLEET_ID,
            event_type: data.event_type as IncidentEventEntry['event_type'],
            message: String(data.message),
            actor_name: String(data.actor_name),
            actor_uid: String(data.actor_uid),
            actor_role: data.actor_role as OperatorRole,
            created_at: toIso(data.created_at),
          };
        });
      },
      async () => {
        const rows = await restRunQuery({
          from: [{ collectionId: 'incident_events' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'fleet_id' },
              op: 'EQUAL',
              value: { stringValue: FLEET_ID },
            },
          },
          limit: 120,
        });
        return rows.map((r) => ({
          id: String(r.data.id),
          incident_id: String(r.data.incident_id),
          fleet_id: FLEET_ID,
          event_type: r.data.event_type as IncidentEventEntry['event_type'],
          message: String(r.data.message),
          actor_name: String(r.data.actor_name),
          actor_uid: String(r.data.actor_uid),
          actor_role: r.data.actor_role as OperatorRole,
          created_at: toIso(r.data.created_at),
        }));
      }
    ).catch(() => [] as IncidentEventEntry[]),
    withRestFallback(
      OperationType.LIST,
      'approval_history',
      async () => {
        const snap = await getDocs(
          query(collection(db, 'approval_history'), where('fleet_id', '==', FLEET_ID), limit(80))
        );
        return snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(d.id),
            incident_id: String(data.incident_id),
            fleet_id: FLEET_ID,
            operator_name: String(data.operator_name),
            operator_uid: String(data.operator_uid),
            role: 'flight_director' as const,
            decision: data.decision as ApprovalDecision,
            comment: String(data.comment || ''),
            created_at: toIso(data.created_at),
          };
        });
      },
      async () => {
        const rows = await restRunQuery({
          from: [{ collectionId: 'approval_history' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'fleet_id' },
              op: 'EQUAL',
              value: { stringValue: FLEET_ID },
            },
          },
          limit: 80,
        });
        return rows.map((r) => ({
          id: String(r.id),
          incident_id: String(r.data.incident_id),
          fleet_id: FLEET_ID,
          operator_name: String(r.data.operator_name),
          operator_uid: String(r.data.operator_uid),
          role: 'flight_director' as const,
          decision: r.data.decision as ApprovalDecision,
          comment: String(r.data.comment || ''),
          created_at: toIso(r.data.created_at),
        }));
      }
    ).catch(() => [] as ApprovalHistoryEntry[]),
  ]);

  return incidents
    .map((inc) => ({
      ...inc,
      timeline: events
        .filter((e) => e.incident_id === inc.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
      approvals: approvals
        .filter((a) => a.incident_id === inc.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function updateIncidentStatus(params: {
  incidentId: string;
  status: IncidentStatus;
  reviewerUid: string;
  reviewerName: string;
  resolutionBanner?: string;
}): Promise<void> {
  const path = `ai_incidents/${params.incidentId}`;
  const fields: Record<string, unknown> = {
    status: params.status,
    reviewed_by_user_id: params.reviewerUid,
    reviewed_by_name: params.reviewerName.slice(0, 118),
  };
  const mask = ['status', 'reviewed_by_user_id', 'reviewed_by_name'];
  if (params.resolutionBanner !== undefined) {
    fields.resolution_banner = params.resolutionBanner.slice(0, 155);
    mask.push('resolution_banner');
  }

  await withRestFallback(
    OperationType.UPDATE,
    path,
    async () => {
      await updateDoc(doc(db, 'ai_incidents', params.incidentId), {
        ...fields,
        updated_at: serverTimestamp(),
      });
    },
    async () => {
      await restCommitWrites([
        {
          relativePath: path,
          fields,
          updateMaskFields: mask,
          serverTimeFields: ['updated_at'],
        },
      ]);
    }
  );
}

export async function deleteAiIncident(incidentId: string): Promise<void> {
  const path = `ai_incidents/${incidentId}`;
  await withRestFallback(
    OperationType.DELETE,
    path,
    async () => {
      await deleteDoc(doc(db, 'ai_incidents', incidentId));
    },
    async () => {
      await restDeleteDoc(path);
    }
  );
}
