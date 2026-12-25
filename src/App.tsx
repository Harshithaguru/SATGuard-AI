import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Database,
  Loader2,
  MailCheck,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthPage } from './components/AuthPage.tsx';
import { MissionHeader, type NavTab } from './components/MissionHeader.tsx';
import { TelemetryCharts } from './components/TelemetryCharts.tsx';
import { DigitalTwinPanel } from './components/DigitalTwinPanel.tsx';
import { PredictiveMaintenancePanel } from './components/PredictiveMaintenancePanel.tsx';
import { DemoScenarioBar } from './components/DemoScenarioBar.tsx';
import { FaultSimulatorPanel } from './components/FaultSimulatorPanel.tsx';
import { OperationalLogsConsole } from './components/OperationalLogsConsole.tsx';
import { AiDiagnosticPanel } from './components/AiDiagnosticPanel.tsx';
import { IncidentsView } from './components/IncidentsView.tsx';
import { FleetView } from './components/FleetView.tsx';
import { OperatorsView } from './components/OperatorsView.tsx';
import {
  deleteAiIncident,
  listAiIncidents,
  listAllOperators,
  listPersistedOperationalLogs,
  listPersistedSatellites,
  persistOperationalLog,
  persistTelemetrySnapshot,
  recordApprovalHistory,
  recordIncidentEvent,
  saveAiIncident,
  seedFleetSatellites,
  syncSatelliteStatus,
  updateIncidentStatus,
  updateOperatorByDirector,
} from './lib/firestoreService.ts';
import {
  FLEET_ID,
  severityScoreToLevel,
  type ApprovalHistoryEntry,
  type DiagnosticResult,
  type FaultType,
  type IncidentEventEntry,
  type IncidentStatus,
  type OperationalLogEntry,
  type OperatorProfile,
  type OperatorRole,
  type SatelliteState,
  type SavedAiIncident,
  type SseTelemetryEvent,
  type TelemetryPoint,
} from './types/orbital.ts';

function getTabFromPath(pathname: string): NavTab {
  if (pathname === '/incidents') return 'incidents';
  if (pathname === '/fleet') return 'fleet';
  if (pathname === '/operators') return 'operators';
  return 'overview';
}

function getPathFromTab(tab: NavTab): string {
  return tab === 'overview' ? '/' : `/${tab}`;
}

function makeLocalId(prefix: string): string {
  return `local-${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const RESTORED_BANNER = 'Mission Health Restored – Simulated';

function MissionControlApp() {
  const {
    user,
    profile,
    authReady,
    profileLoading,
    profileWarning,
    isFlightDirector,
    logout,
    resendVerification,
    refreshAuthProfile,
    dismissProfileWarning,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<NavTab>(() => getTabFromPath(window.location.pathname));
  const [satellites, setSatellites] = useState<SatelliteState[]>([]);
  const [selectedSatId, setSelectedSatId] = useState<string>('SAT-ALPHA-01');
  const [logs, setLogs] = useState<OperationalLogEntry[]>([]);
  const [streamStatus, setStreamStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [connectedOperators, setConnectedOperators] = useState<number>(1);
  const [busyFault, setBusyFault] = useState<string | null>(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [toast, setToast] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);

  // Firestore-backed records
  const [fleetSeeded, setFleetSeeded] = useState<boolean | null>(null);
  const [seedingFleet, setSeedingFleet] = useState(false);
  const [incidents, setIncidents] = useState<SavedAiIncident[]>([]);
  const [incidentsLoading, setIncidentsLoading] = useState(false);
  const [operators, setOperators] = useState<OperatorProfile[]>([]);
  const [operatorsLoading, setOperatorsLoading] = useState(false);

  // AI Diagnostic + Approval state
  const [diagnostic, setDiagnostic] = useState<DiagnosticResult | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [savingIncident, setSavingIncident] = useState(false);
  const [approvingRecovery, setApprovingRecovery] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [resolutionBanner, setResolutionBanner] = useState<string | null>(null);

  // Active open incident ID per satellite for auto-linking fault -> diagnostic -> approval -> before/after chart
  const [activeIncidentIdBySat, setActiveIncidentIdBySat] = useState<Record<string, string>>({});

  // Derive Guided Demo incident & step directly from Firestore-synced incidents (reload-safe)
  const latestDemoIncident = useMemo(() => {
    const matches = incidents
      .filter((i) => i.satellite_id === 'SAT-ALPHA-01' && i.anomaly_type === 'BATTERY_DRAIN')
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return matches[0] ?? null;
  }, [incidents]);

  const activeDemoIncident = useMemo(() => {
    if (!latestDemoIncident || latestDemoIncident.status === 'RESOLVED') return null;
    return latestDemoIncident;
  }, [latestDemoIncident]);

  const alphaSat = useMemo(
    () => satellites.find((s) => s.id === 'SAT-ALPHA-01') ?? null,
    [satellites]
  );

  const demoStep = useMemo<0 | 1 | 2 | 3>(() => {
    if (activeDemoIncident) {
      if (activeDemoIncident.status === 'AWAITING_APPROVAL') return 2;
      if (activeDemoIncident.status === 'RECOVERY_EXECUTED') return 2;
      return 1;
    }
    if (alphaSat?.active_fault === 'BATTERY_DRAIN') return 1;
    if (
      latestDemoIncident?.status === 'RESOLVED' &&
      latestDemoIncident.resolution_banner === RESTORED_BANNER &&
      alphaSat?.active_fault === 'NONE'
    ) {
      return 3;
    }
    return 0;
  }, [activeDemoIncident, latestDemoIncident, alphaSat?.active_fault]);

  const diagnosticSectionRef = useRef<HTMLDivElement | null>(null);
  const canWriteFirestore = Boolean(user && user.emailVerified);

  const showToast = useCallback((tone: 'info' | 'success' | 'error', text: string) => {
    setToast({ tone, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // URL sync for back/forward browser navigation
  useEffect(() => {
    const onPopState = () => {
      if (!user) return;
      const tab = getTabFromPath(window.location.pathname);
      setActiveTab(tab === 'operators' && !isFlightDirector ? 'overview' : tab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, isFlightDirector]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
        window.history.replaceState({}, '', '/login');
      }
    } else if (window.location.pathname === '/login' || window.location.pathname === '/register') {
      window.history.replaceState({}, '', '/');
      setActiveTab('overview');
    }
  }, [authReady, user]);

  const navigateTab = useCallback(
    (tab: NavTab) => {
      if (tab === 'operators' && !isFlightDirector) return;
      setActiveTab(tab);
      window.history.pushState({}, '', getPathFromTab(tab));
    },
    [isFlightDirector]
  );

  // Live SSE Telemetry Stream
  useEffect(() => {
    if (!user) return;

    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      setStreamStatus((prev) => (prev === 'live' ? 'reconnecting' : 'connecting'));
      es = new EventSource('/api/stream/telemetry');

      es.onopen = () => {
        if (!disposed) setStreamStatus('live');
      };

      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as SseTelemetryEvent;
          if (typeof payload.connected_clients === 'number') {
            setConnectedOperators(payload.connected_clients);
          }

          if ((payload.type === 'init' || payload.type === 'reset') && payload.satellites) {
            setSatellites(payload.satellites);
            if (payload.logs) {
              setLogs((prev) => {
                const persisted = payload.type === 'reset' ? [] : prev.filter((l) => l.source === 'persisted');
                const ids = new Set(payload.logs!.map((l) => l.id));
                return [...payload.logs!, ...persisted.filter((p) => !ids.has(p.id))].slice(0, 180);
              });
            }
            if (payload.type === 'reset') {
              setDiagnostic(null);
              setDiagnosticError(null);
              setSaveFeedback(null);
              setResolutionBanner(null);
              setActiveIncidentIdBySat({});
            }
            setStreamStatus('live');
          } else if ((payload.type === 'fault' || payload.type === 'recovery') && payload.satellites) {
            setSatellites(payload.satellites);
            if (payload.log) {
              setLogs((prev) => {
                if (prev.some((l) => l.id === payload.log!.id)) return prev;
                return [payload.log!, ...prev].slice(0, 180);
              });
            }
          } else if (payload.type === 'tick' && payload.ticks && payload.satellite_summary) {
            setSatellites((prev) =>
              prev.map((sat) => {
                const tick = payload.ticks?.[sat.id];
                const summary = payload.satellite_summary?.find((s) => s.id === sat.id);
                if (!tick || !summary) return sat;
                const nextHistory = [...sat.history, tick].slice(-50);
                return {
                  ...sat,
                  ...summary,
                  latest: tick,
                  history: nextHistory,
                };
              })
            );
            if (payload.log) {
              setLogs((prev) => {
                if (prev.some((l) => l.id === payload.log!.id)) return prev;
                return [payload.log!, ...prev].slice(0, 180);
              });
            }
          }
        } catch (err) {
          console.error('Failed to parse SSE telemetry frame:', err);
        }
      };

      es.onerror = () => {
        es?.close();
        if (!disposed) {
          setStreamStatus('reconnecting');
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [user]);

  // Load persisted Firestore state once authenticated & verified
  const loadIncidents = useCallback(async () => {
    if (!canWriteFirestore) return;
    setIncidentsLoading(true);
    try {
      const items = await listAiIncidents();
      setIncidents((prev) => {
        const localOnly = prev.filter((p) => p.id.startsWith('local-'));
        const remoteMap = new Map(prev.map((p) => [p.id, p]));
        const mergedRemote = items.map((item) => {
          const existing = remoteMap.get(item.id);
          if (!existing) return item;
          return {
            ...item,
            before_window: item.before_window ?? existing.before_window,
            after_window: item.after_window ?? existing.after_window,
            diagnostic: item.diagnostic ?? existing.diagnostic,
          };
        });
        const merged = [...localOnly, ...mergedRemote];
        const recoveredMap: Record<string, string> = {};
        for (const inc of merged) {
          if (inc.status !== 'RESOLVED' && !recoveredMap[inc.satellite_id]) {
            recoveredMap[inc.satellite_id] = inc.id;
          }
        }
        setActiveIncidentIdBySat((prev) => ({ ...recoveredMap, ...prev }));
        return merged;
      });
    } catch (err) {
      console.error('Failed to load incidents:', err);
    } finally {
      setIncidentsLoading(false);
    }
  }, [canWriteFirestore]);

  const loadOperators = useCallback(async () => {
    if (!canWriteFirestore || !isFlightDirector) return;
    setOperatorsLoading(true);
    try {
      const list = await listAllOperators();
      setOperators(list);
    } catch (err) {
      console.error('Failed to load operators:', err);
    } finally {
      setOperatorsLoading(false);
    }
  }, [canWriteFirestore, isFlightDirector]);

  useEffect(() => {
    if (!authReady || !canWriteFirestore) return;

    let cancelled = false;
    (async () => {
      try {
        const satIds = await listPersistedSatellites();
        if (!cancelled) setFleetSeeded(satIds.length >= 3);
      } catch (err) {
        console.error('Fleet seed status check failed:', err);
      }

      try {
        const persistedLogs = await listPersistedOperationalLogs();
        if (!cancelled && persistedLogs.length > 0) {
          setLogs((prev) => {
            const seen = new Set(prev.map((l) => l.message + l.satellite_id));
            const unique = persistedLogs.filter((p) => !seen.has(p.message + p.satellite_id));
            return [...prev, ...unique].slice(0, 180);
          });
        }
      } catch {
        // Optional index may not exist; live SSE logs remain fully operational
      }

      if (!cancelled) {
        await loadIncidents();
        if (isFlightDirector) {
          await loadOperators();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, canWriteFirestore, isFlightDirector, loadIncidents, loadOperators]);

  const handleSeedFleet = useCallback(async () => {
    if (!isFlightDirector || satellites.length === 0) return;
    setSeedingFleet(true);
    try {
      await seedFleetSatellites(satellites);
      setFleetSeeded(true);
      showToast('success', 'Satellite fleet records initialized in Firestore.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to initialize fleet records.');
    } finally {
      setSeedingFleet(false);
    }
  }, [isFlightDirector, satellites, showToast]);

  // Select user's preferred satellite once fleet loads
  useEffect(() => {
    if (profile?.assigned_satellite_id && satellites.some((s) => s.id === profile.assigned_satellite_id)) {
      setSelectedSatId((prev) => (prev === 'SAT-ALPHA-01' ? profile.assigned_satellite_id : prev));
    }
  }, [profile?.assigned_satellite_id, satellites]);

  const selectedSat = useMemo(
    () => satellites.find((s) => s.id === selectedSatId) || satellites[0] || null,
    [satellites, selectedSatId]
  );

  // Fleet-wide KPI metrics
  const kpis = useMemo(() => {
    if (satellites.length === 0) {
      return { avgHealth: 0, anomalies: 0, avgLatency: 0, avgUptime: 0, activeFaultSats: [] as SatelliteState[] };
    }
    const avgHealth =
      satellites.reduce((sum, s) => sum + s.health_score, 0) / satellites.length;
    const activeFaultSats = satellites.filter((s) => s.active_fault !== 'NONE');
    const avgLatency =
      satellites.reduce((sum, s) => sum + s.signal_latency_ms, 0) / satellites.length;
    const avgUptime =
      satellites.reduce((sum, s) => sum + s.uptime_pct, 0) / satellites.length;
    return {
      avgHealth,
      anomalies: activeFaultSats.length,
      avgLatency,
      avgUptime,
      activeFaultSats,
    };
  }, [satellites]);

  const appendEventToLocalIncident = useCallback(
    (incidentId: string, event: IncidentEventEntry, nextStatus?: IncidentStatus) => {
      setIncidents((prev) =>
        prev.map((inc) =>
          inc.id === incidentId
            ? {
                ...inc,
                status: nextStatus ?? inc.status,
                timeline: [...(inc.timeline || []), event],
                updated_at: event.created_at,
              }
            : inc
        )
      );
    },
    []
  );

  const appendApprovalToLocalIncident = useCallback(
    (incidentId: string, approval: ApprovalHistoryEntry, patch?: Partial<SavedAiIncident>) => {
      setIncidents((prev) =>
        prev.map((inc) =>
          inc.id === incidentId
            ? {
                ...inc,
                ...patch,
                approvals: [approval, ...(inc.approvals || [])],
                updated_at: approval.created_at,
              }
            : inc
        )
      );
    },
    []
  );

  const handleInjectFault = useCallback(
    async (faultType: Exclude<FaultType, 'NONE'>, targetSatId?: string) => {
      const satId = targetSatId || selectedSat?.id;
      if (!satId) return;
      if (targetSatId && targetSatId !== selectedSatId) {
        setSelectedSatId(targetSatId);
      }

      // Duplicate incident guard for reload-safe Guided Demo & repeated fault clicks
      const existingActive = incidents.find(
        (i) => i.satellite_id === satId && i.anomaly_type === faultType && i.status !== 'RESOLVED'
      );
      if (existingActive) {
        setActiveIncidentIdBySat((prev) => ({ ...prev, [satId]: existingActive.id }));
        showToast(
          'info',
          `Resuming existing active ${faultType.replace(/_/g, ' ')} incident on ${satId} (no duplicate created).`
        );
        return;
      }

      setBusyFault(faultType);
      setDiagnosticError(null);
      setSaveFeedback(null);
      setResolutionBanner(null);

      try {
        const res = await fetch('/api/faults/inject', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            satelliteId: satId,
            faultType,
            triggeredBy: profile?.full_name || 'Operator',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Fault injection failed');
        }

        const beforeWindow: TelemetryPoint[] = Array.isArray(data.beforeWindow)
          ? data.beforeWindow
          : [data.point];

        const now = new Date().toISOString();
        const actorName = profile?.full_name || 'Operator';
        const actorUid = user?.uid || 'local-operator';
        const actorRole: OperatorRole = isFlightDirector ? 'flight_director' : 'telemetry_analyst';

        const localEvent: IncidentEventEntry = {
          id: makeLocalId('evt'),
          incident_id: '',
          fleet_id: FLEET_ID,
          event_type: 'DETECTED',
          message: `CRITICAL anomaly detected: ${faultType.replace(/_/g, ' ')} on ${satId}.`,
          actor_name: actorName,
          actor_uid: actorUid,
          actor_role: actorRole,
          created_at: now,
        };

        let incidentId = makeLocalId('inc');
        const stubDiagnostic: DiagnosticResult = {
          fault_summary: `${faultType.replace(/_/g, ' ')} anomaly active on ${satId}`,
          anomaly_type: faultType,
          severity_score: 86,
          severity_level: 'CRITICAL',
          abnormal_parameter: {
            metric: 'Pending AI Investigation',
            current_value: 'Out of envelope',
            nominal_range: 'See spacecraft profile',
            deviation: 'CRITICAL',
          },
          telemetry_history_change: {
            summary: `Captured ${beforeWindow.length} anomalous telemetry frames.`,
            delta_value: `${beforeWindow.length} frames`,
            window_label: 'Fault onset',
          },
          affected_subsystem:
            faultType === 'BATTERY_DRAIN'
              ? 'POWER'
              : faultType === 'THERMAL_RUNAWAY'
                ? 'THERMAL'
                : faultType === 'COMMS_BLACKOUT'
                  ? 'COMMS'
                  : 'ADCS',
          affected_subsystems: [
            faultType === 'BATTERY_DRAIN'
              ? 'POWER'
              : faultType === 'THERMAL_RUNAWAY'
                ? 'THERMAL'
                : faultType === 'COMMS_BLACKOUT'
                  ? 'COMMS'
                  : 'ADCS',
          ],
          probable_root_causes: [],
          supporting_evidence: [],
          uncertainty_confidence: {
            level: 'Pending Investigation',
            score_pct: 50,
            confirmation_needed: 'Run AI Investigation to compute confidence and root-cause evidence.',
          },
          root_cause_explanation:
            data.log?.message || `Controlled fault ${faultType} injected for mission simulation.`,
          recommended_actions: [
            'Run AI Investigation to generate evidence-backed root cause and playbook.',
          ],
          estimated_recovery_minutes: 10,
          source: 'fallback_playbook',
        };

        if (canWriteFirestore && user && fleetSeeded) {
          try {
            const saved = await saveAiIncident({
              satelliteId: satId,
              diagnostic: stubDiagnostic,
              status: 'OPEN',
              reviewerUid: user.uid,
              reviewerName: actorName,
            });
            incidentId = saved.id;
            const persistedEvt = await recordIncidentEvent({
              incidentId,
              eventType: 'DETECTED',
              message: localEvent.message,
              actorName,
              actorUid: user.uid,
              actorRole,
            });
            setIncidents((prev) => [
              { ...saved, timeline: [persistedEvt], approvals: [], before_window: beforeWindow },
              ...prev,
            ]);
          } catch (fsErr) {
            console.error('Firestore incident auto-open warning:', fsErr);
            setIncidents((prev) => [
              {
                id: incidentId,
                fleet_id: FLEET_ID,
                satellite_id: satId,
                anomaly_type: faultType,
                severity_score: 86,
                severity_level: 'CRITICAL',
                summary: stubDiagnostic.fault_summary,
                ai_explanation: stubDiagnostic.root_cause_explanation,
                recommended_actions: stubDiagnostic.recommended_actions,
                status: 'OPEN',
                reviewed_by_user_id: actorUid,
                reviewed_by_name: actorName,
                source: 'fallback_playbook',
                diagnostic: stubDiagnostic,
                timeline: [{ ...localEvent, incident_id: incidentId }],
                approvals: [],
                before_window: beforeWindow,
                created_at: now,
                updated_at: now,
              },
              ...prev,
            ]);
          }
        } else {
          setIncidents((prev) => [
            {
              id: incidentId,
              fleet_id: FLEET_ID,
              satellite_id: satId,
              anomaly_type: faultType,
              severity_score: 86,
              severity_level: 'CRITICAL',
              summary: stubDiagnostic.fault_summary,
              ai_explanation: stubDiagnostic.root_cause_explanation,
              recommended_actions: stubDiagnostic.recommended_actions,
              status: 'OPEN',
              reviewed_by_user_id: actorUid,
              reviewed_by_name: actorName,
              source: 'fallback_playbook',
              diagnostic: stubDiagnostic,
              timeline: [{ ...localEvent, incident_id: incidentId }],
              approvals: [],
              before_window: beforeWindow,
              created_at: now,
              updated_at: now,
            },
            ...prev,
          ]);
        }

        setActiveIncidentIdBySat((prev) => ({ ...prev, [satId]: incidentId }));

        showToast('error', `Fault injected on ${satId}: ${faultType.replace(/_/g, ' ')}. Incident opened.`);

        // Persist critical event + anomaly telemetry snapshot to Firestore
        if (canWriteFirestore && user) {
          try {
            await Promise.all([
              persistTelemetrySnapshot(data.point, user.uid),
              persistOperationalLog(data.log, user.uid),
            ]);
            if (isFlightDirector && fleetSeeded) {
              await syncSatelliteStatus(data.satellite);
            }
          } catch (fsErr) {
            console.error('Firestore fault persistence warning:', fsErr);
          }
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to inject fault.');
      } finally {
        setBusyFault(null);
      }
    },
    [selectedSat?.id, selectedSatId, incidents, profile?.full_name, user, isFlightDirector, canWriteFirestore, fleetSeeded, showToast]
  );

  const handleRunDiagnostic = useCallback(
    async (targetSatId?: string, linkedIncidentId?: string) => {
      const sat = (targetSatId ? satellites.find((s) => s.id === targetSatId) : selectedSat) || selectedSat;
      if (!sat) return;
      if (targetSatId && targetSatId !== selectedSatId) {
        setSelectedSatId(targetSatId);
      }

      setDiagnosing(true);
      setDiagnosticError(null);
      setSaveFeedback(null);

      try {
        const recentLogs = logs.filter((l) => l.satellite_id === sat.id).slice(0, 15);
        const res = await fetch('/api/ai/diagnose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            satelliteId: sat.id,
            telemetryWindow: sat.history.slice(-18),
            logs: recentLogs,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Diagnostic generation failed');
        }
        const result: DiagnosticResult = data.diagnostic;
        setDiagnostic(result);

        // Link diagnostic to explicit incident or active open incident for this satellite
        const activeIncId = linkedIncidentId || activeIncidentIdBySat[sat.id];
        const actorName = profile?.full_name || 'Operator';
        const actorUid = user?.uid || 'local-operator';
        const actorRole: OperatorRole = isFlightDirector ? 'flight_director' : 'telemetry_analyst';
        const now = new Date().toISOString();

        if (activeIncId) {
          const nextStatus: IncidentStatus = sat.active_fault !== 'NONE' ? 'AWAITING_APPROVAL' : 'INVESTIGATING';
          setIncidents((prev) =>
            prev.map((inc) =>
              inc.id === activeIncId
                ? {
                    ...inc,
                    status: nextStatus,
                    severity_score: result.severity_score,
                    severity_level: result.severity_level || severityScoreToLevel(result.severity_score),
                    summary: result.fault_summary,
                    ai_explanation: result.root_cause_explanation,
                    recommended_actions: result.recommended_actions,
                    source: result.source,
                    diagnostic: result,
                    updated_at: now,
                  }
                : inc
            )
          );

          const diagEvt: IncidentEventEntry = {
            id: makeLocalId('evt'),
            incident_id: activeIncId,
            fleet_id: FLEET_ID,
            event_type: 'DIAGNOSTIC_RUN',
            message: `AI diagnostic completed (${result.uncertainty_confidence.level} ${result.uncertainty_confidence.score_pct}%): ${result.abnormal_parameter.metric}.`,
            actor_name: actorName,
            actor_uid: actorUid,
            actor_role: actorRole,
            created_at: now,
          };
          appendEventToLocalIncident(activeIncId, diagEvt, nextStatus);

          if (canWriteFirestore && user && !activeIncId.startsWith('local-')) {
            await Promise.all([
              updateIncidentStatus({
                incidentId: activeIncId,
                status: nextStatus,
                reviewerUid: user.uid,
                reviewerName: actorName,
              }).catch(() => undefined),
              recordIncidentEvent({
                incidentId: activeIncId,
                eventType: 'DIAGNOSTIC_RUN',
                message: diagEvt.message,
                actorName,
                actorUid: user.uid,
                actorRole,
              }).catch(() => undefined),
              recordIncidentEvent({
                incidentId: activeIncId,
                eventType: 'PLAYBOOK_GENERATED',
                message: `Recovery playbook ready (${result.recommended_actions.length} steps). Awaiting Flight Director approval.`,
                actorName,
                actorUid: user.uid,
                actorRole,
              }).catch(() => undefined),
            ]);
          }
        }
      } catch (err) {
        setDiagnosticError(err instanceof Error ? err.message : 'AI diagnostic request failed.');
      } finally {
        setDiagnosing(false);
      }
    },
    [
      satellites,
      selectedSat,
      selectedSatId,
      logs,
      activeIncidentIdBySat,
      profile?.full_name,
      user,
      isFlightDirector,
      canWriteFirestore,
      appendEventToLocalIncident,
    ]
  );

  const executeApprovedRecovery = useCallback(
    async (satId: string, incidentId: string | undefined, comment: string) => {
      if (!isFlightDirector) {
        showToast('error', 'Only Flight Directors can approve and execute recovery commands.');
        return;
      }
      setApprovingRecovery(true);
      setBusyFault('RECOVER');
      try {
        const res = await fetch('/api/faults/recover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            satelliteId: satId,
            executedBy: profile?.full_name || 'Flight Director',
            role: 'flight_director',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Recovery failed');
        }

        const afterWindow: TelemetryPoint[] = Array.isArray(data.afterWindow)
          ? data.afterWindow
          : [data.point];
        const now = new Date().toISOString();
        const actorName = profile?.full_name || 'Flight Director';
        const actorUid = user?.uid || 'local-director';

        const approvalEntry: ApprovalHistoryEntry = {
          id: makeLocalId('apr'),
          incident_id: incidentId || 'manual',
          fleet_id: FLEET_ID,
          operator_name: actorName,
          operator_uid: actorUid,
          role: 'flight_director',
          decision: 'APPROVED',
          comment,
          created_at: now,
        };

        if (incidentId) {
          appendApprovalToLocalIncident(incidentId, approvalEntry, {
            status: 'RESOLVED',
            after_window: afterWindow,
            resolution_banner: RESTORED_BANNER,
            reviewed_by_name: actorName,
            reviewed_by_user_id: actorUid,
          });
          appendEventToLocalIncident(incidentId, {
            id: makeLocalId('evt'),
            incident_id: incidentId,
            fleet_id: FLEET_ID,
            event_type: 'RECOVERY_EXECUTED',
            message: `Flight Director approved and executed recovery on ${satId}.`,
            actor_name: actorName,
            actor_uid: actorUid,
            actor_role: 'flight_director',
            created_at: now,
          });
          appendEventToLocalIncident(
            incidentId,
            {
              id: makeLocalId('evt'),
              incident_id: incidentId,
              fleet_id: FLEET_ID,
              event_type: 'RESOLVED',
              message: RESTORED_BANNER,
              actor_name: actorName,
              actor_uid: actorUid,
              actor_role: 'flight_director',
              created_at: now,
            },
            'RESOLVED'
          );

          if (canWriteFirestore && user && !incidentId.startsWith('local-')) {
            await Promise.all([
              recordApprovalHistory({
                incidentId,
                operatorName: actorName,
                operatorUid: user.uid,
                decision: 'APPROVED',
                comment,
              }).catch(() => undefined),
              recordIncidentEvent({
                incidentId,
                eventType: 'RECOVERY_EXECUTED',
                message: `Flight Director approved and executed recovery on ${satId}.`,
                actorName,
                actorUid: user.uid,
                actorRole: 'flight_director',
              }).catch(() => undefined),
              recordIncidentEvent({
                incidentId,
                eventType: 'RESOLVED',
                message: RESTORED_BANNER,
                actorName,
                actorUid: user.uid,
                actorRole: 'flight_director',
              }).catch(() => undefined),
              updateIncidentStatus({
                incidentId,
                status: 'RESOLVED',
                reviewerUid: user.uid,
                reviewerName: actorName,
                resolutionBanner: RESTORED_BANNER,
              }).catch(() => undefined),
            ]);
          }
        }

        if (canWriteFirestore && user) {
          await Promise.all([
            persistTelemetrySnapshot(data.point, user.uid),
            persistOperationalLog(data.log, user.uid),
            fleetSeeded ? syncSatelliteStatus(data.satellite) : Promise.resolve(),
          ]).catch((fsErr) => console.error('Firestore recovery persistence warning:', fsErr));
        }

        setResolutionBanner(RESTORED_BANNER);
        showToast('success', `${satId}: ${RESTORED_BANNER}`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Unable to execute recovery.');
      } finally {
        setApprovingRecovery(false);
        setBusyFault(null);
      }
    },
    [
      isFlightDirector,
      profile?.full_name,
      user,
      canWriteFirestore,
      fleetSeeded,
      appendApprovalToLocalIncident,
      appendEventToLocalIncident,
      showToast,
    ]
  );

  const handleRejectRecovery = useCallback(
    async (incidentId: string | undefined, comment: string) => {
      if (!isFlightDirector || !incidentId) return;
      const now = new Date().toISOString();
      const actorName = profile?.full_name || 'Flight Director';
      const actorUid = user?.uid || 'local-director';

      const approvalEntry: ApprovalHistoryEntry = {
        id: makeLocalId('apr'),
        incident_id: incidentId,
        fleet_id: FLEET_ID,
        operator_name: actorName,
        operator_uid: actorUid,
        role: 'flight_director',
        decision: 'REJECTED',
        comment,
        created_at: now,
      };

      appendApprovalToLocalIncident(incidentId, approvalEntry, {
        status: 'INVESTIGATING',
      });
      appendEventToLocalIncident(
        incidentId,
        {
          id: makeLocalId('evt'),
          incident_id: incidentId,
          fleet_id: FLEET_ID,
          event_type: 'APPROVAL_RECORDED',
          message: `Playbook REJECTED — returned to INVESTIGATING. Reason: ${comment}`,
          actor_name: actorName,
          actor_uid: actorUid,
          actor_role: 'flight_director',
          created_at: now,
        },
        'INVESTIGATING'
      );

      if (canWriteFirestore && user && !incidentId.startsWith('local-')) {
        await Promise.all([
          recordApprovalHistory({
            incidentId,
            operatorName: actorName,
            operatorUid: user.uid,
            decision: 'REJECTED',
            comment,
          }).catch(() => undefined),
          updateIncidentStatus({
            incidentId,
            status: 'INVESTIGATING',
            reviewerUid: user.uid,
            reviewerName: actorName,
          }).catch(() => undefined),
          recordIncidentEvent({
            incidentId,
            eventType: 'APPROVAL_RECORDED',
            message: `Playbook REJECTED — returned to INVESTIGATING. Reason: ${comment}`,
            actorName,
            actorUid: user.uid,
            actorRole: 'flight_director',
          }).catch(() => undefined),
        ]);
      }
      showToast('info', 'Rejected & returned to INVESTIGATING. You can re-run AI Investigation.');
    },
    [isFlightDirector, profile?.full_name, user, canWriteFirestore, appendApprovalToLocalIncident, appendEventToLocalIncident, showToast]
  );

  const handleRecover = useCallback(
    async (targetSatId?: string) => {
      const satId = targetSatId || selectedSat?.id;
      if (!satId) return;
      await executeApprovedRecovery(
        satId,
        activeIncidentIdBySat[satId],
        `Direct Flight Director recovery command executed for ${satId}.`
      );
    },
    [selectedSat?.id, executeApprovedRecovery, activeIncidentIdBySat]
  );

  const handleResetDemo = useCallback(async () => {
    if (!isFlightDirector) return;
    setBusyFault('RESET');
    try {
      const res = await fetch('/api/demo/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'flight_director' }),
      });
      if (!res.ok) throw new Error('Unable to reset demo fleet.');

      // Close/reset the latest demo incident record cleanly so reloading stays at Step 1
      if (latestDemoIncident && user && profile) {
        const resetBanner = 'Demo Reset by Flight Director';
        setIncidents((prev) =>
          prev.map((inc) =>
            inc.id === latestDemoIncident.id
              ? { ...inc, status: 'RESOLVED', resolution_banner: resetBanner }
              : inc
          )
        );
        if (canWriteFirestore && !latestDemoIncident.id.startsWith('local-')) {
          await updateIncidentStatus({
            incidentId: latestDemoIncident.id,
            status: 'RESOLVED',
            reviewerUid: user.uid,
            reviewerName: profile.full_name,
            resolutionBanner: resetBanner,
          }).catch(() => undefined);
        }
      }

      setDiagnostic(null);
      setResolutionBanner(null);
      setSaveFeedback(null);
      setActiveIncidentIdBySat({});
      showToast('info', 'Simulation fleet reset to nominal baselines. Ready for the next demo run.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Demo reset failed.');
    } finally {
      setBusyFault(null);
    }
  }, [isFlightDirector, latestDemoIncident, user, profile, canWriteFirestore, showToast]);

  const handleCaptureSnapshot = useCallback(async () => {
    if (!selectedSat || !canWriteFirestore || !user) return;
    setSnapshotBusy(true);
    try {
      await persistTelemetrySnapshot(selectedSat.latest, user.uid);
      showToast('success', `Telemetry snapshot saved for ${selectedSat.id}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Snapshot save failed.');
    } finally {
      setSnapshotBusy(false);
    }
  }, [selectedSat, canWriteFirestore, user, showToast]);

  const handleSaveIncident = useCallback(
    async (status: IncidentStatus) => {
      if (!diagnostic || !selectedSat || !user || !profile || !canWriteFirestore) return;
      setSavingIncident(true);
      setSaveFeedback(null);
      try {
        if (!fleetSeeded && isFlightDirector && satellites.length > 0) {
          await seedFleetSatellites(satellites);
          setFleetSeeded(true);
        } else if (!fleetSeeded && !isFlightDirector) {
          showToast('info', 'Ask a Flight Director to initialize fleet records in Firestore first.');
          setSavingIncident(false);
          return;
        }

        const saved = await saveAiIncident({
          satelliteId: selectedSat.id,
          diagnostic,
          status,
          reviewerUid: user.uid,
          reviewerName: profile.full_name,
        });
        setIncidents((prev) => [
          { ...saved, before_window: selectedSat.history.slice(-8) },
          ...prev,
        ]);
        setActiveIncidentIdBySat((prev) => ({ ...prev, [selectedSat.id]: saved.id }));
        setSaveFeedback('Saved to Incidents audit archive.');
        showToast('success', `Incident report archived (${status}).`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Could not save incident report.');
      } finally {
        setSavingIncident(false);
      }
    },
    [diagnostic, selectedSat, user, profile, canWriteFirestore, fleetSeeded, isFlightDirector, satellites, showToast]
  );

  const handleUpdateIncidentStatus = useCallback(
    async (incidentId: string, status: IncidentStatus) => {
      if (!user || !profile) return;
      if (!incidentId.startsWith('local-')) {
        await updateIncidentStatus({
          incidentId,
          status,
          reviewerUid: user.uid,
          reviewerName: profile.full_name,
        });
      }
      setIncidents((prev) =>
        prev.map((item) =>
          item.id === incidentId
            ? { ...item, status, reviewed_by_name: profile.full_name, reviewed_by_user_id: user.uid }
            : item
        )
      );
      showToast('success', `Incident marked ${status}.`);
    },
    [user, profile, showToast]
  );

  const handleDeleteIncident = useCallback(
    async (incidentId: string) => {
      await deleteAiIncident(incidentId);
      setIncidents((prev) => prev.filter((item) => item.id !== incidentId));
      showToast('info', 'Incident report deleted.');
    },
    [showToast]
  );

  const handleUpdateOperator = useCallback(
    async (
      targetUid: string,
      updates: { full_name: string; role: OperatorRole; assigned_satellite_id: string }
    ) => {
      await updateOperatorByDirector(targetUid, updates);
      setOperators((prev) =>
        prev.map((op) => (op.id === targetUid ? { ...op, ...updates } : op))
      );
    },
    []
  );

  const handleLogout = useCallback(async () => {
    await logout();
    window.history.replaceState({}, '', '/login');
  }, [logout]);

  if (!authReady || (Boolean(user) && profileLoading && !profile)) {
    return (
      <div className="min-h-screen bg-[#07090E] flex items-center justify-center text-slate-400 gap-3 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
        <span>Initializing SATGuard AI session...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthPage
        onSuccess={() => {
          window.history.replaceState({}, '', '/');
          setActiveTab('overview');
        }}
      />
    );
  }

  const effectiveProfile: OperatorProfile = profile ?? {
    id: user.uid,
    full_name: user.displayName || user.email?.split('@')[0] || 'Orbital Operator',
    email: user.email || '',
    role: isFlightDirector ? 'flight_director' : 'telemetry_analyst',
    assigned_satellite_id: 'SAT-ALPHA-01',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const alertSat = kpis.activeFaultSats[0] || null;

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col">
      <MissionHeader
        activeTab={activeTab}
        onSelectTab={navigateTab}
        profile={effectiveProfile}
        isFlightDirector={isFlightDirector}
        onLogout={handleLogout}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-md border text-xs font-medium shadow-lg max-w-sm ${
            toast.tone === 'error'
              ? 'bg-rose-950/95 border-rose-500/60 text-rose-100'
              : toast.tone === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100'
                : 'bg-[#0D121C] border-slate-700 text-slate-100'
          }`}
        >
          {toast.text}
        </div>
      )}

      <main className="flex-1 max-w-[1480px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {profileWarning && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-amber-950/35 border border-amber-500/40 rounded-lg text-xs text-amber-100">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{profileWarning}</span>
            </div>
            <button
              type="button"
              onClick={dismissProfileWarning}
              className="px-3 py-1 border border-amber-400/50 rounded hover:bg-amber-900/40 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {!user.emailVerified && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-amber-950/35 border border-amber-500/40 rounded-lg text-xs text-amber-100">
            <div className="flex items-center gap-2.5">
              <MailCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Verify your email ({user.email}) to unlock persisting telemetry snapshots, logs, and AI incident audits to Firestore.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await resendVerification();
                  showToast('info', 'Verification email sent.');
                }}
                className="px-3 py-1.5 border border-amber-400/50 rounded hover:bg-amber-900/40 cursor-pointer"
              >
                Resend Email
              </button>
              <button
                type="button"
                onClick={refreshAuthProfile}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-400 text-slate-950 font-semibold rounded hover:bg-amber-300 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                I&apos;ve Verified
              </button>
            </div>
          </div>
        )}

        {alertSat && (
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-rose-950/45 border border-rose-500/60 rounded-lg">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-rose-100">
                  Critical Anomaly Active on {alertSat.id} — {alertSat.active_fault.replace(/_/g, ' ')}
                </p>
                <p className="text-xs text-rose-200/80 font-mono tabular-nums">
                  Health {alertSat.health_score.toFixed(1)}% · Bus {alertSat.latest.battery_voltage.toFixed(2)} V · Temp {alertSat.latest.solar_array_temp.toFixed(1)} °C · Vib {alertSat.latest.wheel_vibration_g.toFixed(3)} g · Link {alertSat.latest.link_margin_db.toFixed(1)} dB
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigateTab('overview');
                  void handleRunDiagnostic(alertSat.id);
                  setTimeout(() => {
                    diagnosticSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 100);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-rose-500 text-white rounded-md hover:bg-rose-400 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Run AI Investigation
              </button>

              {isFlightDirector && (
                <button
                  type="button"
                  disabled={busyFault !== null}
                  onClick={() => void handleRecover(alertSat.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0D121C] border border-emerald-500/50 text-emerald-200 rounded-md hover:bg-emerald-950/60 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Restore Nominal
                </button>
              )}
            </div>
          </div>
        )}

        {isFlightDirector && fleetSeeded === false && satellites.length > 0 && activeTab === 'overview' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#0D121C] border border-cyan-500/40 rounded-lg text-xs">
            <div className="flex items-center gap-2.5 text-slate-200">
              <Database className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>
                Initialize fleet satellite documents in Firestore once so incident reports and approval audits persist to the cloud.
              </span>
            </div>
            <button
              type="button"
              disabled={seedingFleet}
              onClick={handleSeedFleet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 text-slate-950 font-semibold rounded hover:bg-cyan-400 transition-colors cursor-pointer disabled:opacity-60"
            >
              {seedingFleet && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Seed Fleet Data
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
                  Mission Telemetry Overview
                </h1>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        streamStatus === 'live'
                          ? 'bg-emerald-400'
                          : streamStatus === 'reconnecting'
                            ? 'bg-amber-400'
                            : 'bg-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    {streamStatus === 'live'
                      ? 'Live stream'
                      : streamStatus === 'reconnecting'
                        ? 'Reconnecting'
                        : 'Connecting'}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {connectedOperators} active {connectedOperators === 1 ? 'console' : 'consoles'}
                  </span>
                  {selectedSat && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-300">
                        {selectedSat.orbit_type} ~{selectedSat.altitude_km.toLocaleString()} km
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] px-1.5 py-0.5 rounded border ${
                          (selectedSat.orbital_phase ?? selectedSat.latest.orbital_phase) === 'ECLIPSE'
                            ? 'bg-indigo-950/60 border-indigo-400/50 text-indigo-200'
                            : 'bg-sky-950/50 border-sky-400/40 text-sky-200'
                        }`}
                      >
                        {(selectedSat.orbital_phase ?? selectedSat.latest.orbital_phase) === 'ECLIPSE' ? (
                          <Moon className="w-3 h-3" />
                        ) : (
                          <Sun className="w-3 h-3" />
                        )}
                        {(selectedSat.orbital_phase ?? selectedSat.latest.orbital_phase) === 'ECLIPSE'
                          ? 'Eclipse'
                          : 'Sunlit'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="satellite-selector" className="sr-only">
                  Select Satellite
                </label>
                <select
                  id="satellite-selector"
                  value={selectedSatId}
                  onChange={(e) => {
                    setSelectedSatId(e.target.value);
                    setDiagnostic(null);
                    setDiagnosticError(null);
                    setSaveFeedback(null);
                    setResolutionBanner(null);
                  }}
                  className="px-3.5 py-2 bg-[#0D121C] border border-slate-700 rounded-md text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                >
                  {satellites.map((sat) => (
                    <option key={sat.id} value={sat.id}>
                      {sat.id} — {sat.orbit_type} ({sat.status})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={!selectedSat || !canWriteFirestore || snapshotBusy}
                  onClick={handleCaptureSnapshot}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0D121C] border border-slate-700 text-slate-200 rounded-md hover:border-cyan-500/60 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {snapshotBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  Save Snapshot
                </button>
              </div>
            </div>

            {/* One-Click End-to-End Demo Runner (Reload-Safe via Firestore) */}
            <DemoScenarioBar
              demoStep={demoStep}
              busy={busyFault !== null || diagnosing || approvingRecovery}
              isFlightDirector={isFlightDirector}
              syncedFromFirestore={Boolean(canWriteFirestore && fleetSeeded)}
              onStartDemoFault={() => void handleInjectFault('BATTERY_DRAIN', 'SAT-ALPHA-01')}
              onRunDemoDiagnostic={() => {
                void handleRunDiagnostic('SAT-ALPHA-01', activeDemoIncident?.id);
                setTimeout(() => {
                  diagnosticSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 100);
              }}
              onApproveDemoRecovery={() =>
                void executeApprovedRecovery(
                  'SAT-ALPHA-01',
                  activeDemoIncident?.id ?? activeIncidentIdBySat['SAT-ALPHA-01'],
                  'Approved SAT-ALPHA-01 Battery Drain recovery playbook via guided demo.'
                )
              }
              onResetDemo={() => void handleResetDemo()}
              onViewIncidents={() => navigateTab('incidents')}
            />

            {/* 4-Column Mission KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 space-y-2">
                <p className="text-xs text-slate-400">Fleet Health Score</p>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span
                    className={`text-3xl font-semibold ${
                      kpis.avgHealth < 70
                        ? 'text-rose-400'
                        : kpis.avgHealth < 88
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    {kpis.avgHealth.toFixed(1)}
                  </span>
                  <span className="text-xs text-slate-500">%</span>
                </div>
                <p className="text-xs text-slate-500">Aggregate across {satellites.length} satellites</p>
              </div>

              <div className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 space-y-2">
                <p className="text-xs text-slate-400">Active Anomalies</p>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className={`text-3xl font-semibold ${kpis.anomalies > 0 ? 'text-rose-400' : 'text-white'}`}>
                    {kpis.anomalies}
                  </span>
                  <span className="text-xs text-slate-500">faults</span>
                </div>
                <p className="text-xs text-slate-500">
                  {kpis.anomalies > 0
                    ? `Impacting ${kpis.activeFaultSats.map((s) => s.id).join(', ')}`
                    : 'All subsystems inside envelope'}
                </p>
              </div>

              <div className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 space-y-2">
                <p className="text-xs text-slate-400">Signal Latency</p>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="text-3xl font-semibold text-cyan-400">
                    {selectedSat ? selectedSat.signal_latency_ms : Math.round(kpis.avgLatency)}
                  </span>
                  <span className="text-xs text-slate-500">ms</span>
                </div>
                <p className="text-xs text-slate-500">
                  {selectedSat ? `${selectedSat.id} round-trip` : 'Fleet average RTT'}
                </p>
              </div>

              <div className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 space-y-2">
                <p className="text-xs text-slate-400">Orbital Uptime</p>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="text-3xl font-semibold text-white">
                    {selectedSat ? selectedSat.uptime_pct.toFixed(2) : kpis.avgUptime.toFixed(2)}
                  </span>
                  <span className="text-xs text-slate-500">%</span>
                </div>
                <p className="text-xs text-slate-500">Trailing 30-day pass availability</p>
              </div>
            </div>

            {!selectedSat ? (
              <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-400 bg-[#0D121C] border border-slate-800 rounded-lg">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                Waiting for first telemetry frame...
              </div>
            ) : (
              <>
                <DigitalTwinPanel satellite={selectedSat} logs={logs} />

                <TelemetryCharts satellite={selectedSat} />

                <PredictiveMaintenancePanel satellite={selectedSat} />

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  <div className="xl:col-span-4 space-y-5">
                    <FaultSimulatorPanel
                      satellite={selectedSat}
                      isFlightDirector={isFlightDirector}
                      busyFault={busyFault}
                      onInjectFault={(ft) => void handleInjectFault(ft)}
                      onRecover={() => void handleRecover()}
                    />
                  </div>

                  <div ref={diagnosticSectionRef} className="xl:col-span-8">
                    <AiDiagnosticPanel
                      satellite={selectedSat}
                      diagnostic={diagnostic}
                      diagnosing={diagnosing}
                      diagnosticError={diagnosticError}
                      savingIncident={savingIncident}
                      approvingRecovery={approvingRecovery}
                      saveFeedback={saveFeedback}
                      resolutionBanner={resolutionBanner}
                      isFlightDirector={isFlightDirector}
                      canWriteFirestore={canWriteFirestore}
                      onRunDiagnostic={() => void handleRunDiagnostic()}
                      onSaveIncident={(status) => void handleSaveIncident(status)}
                      onApproveRecovery={(comment) =>
                        void executeApprovedRecovery(
                          selectedSat.id,
                          activeIncidentIdBySat[selectedSat.id],
                          comment
                        )
                      }
                      onRejectRecovery={(comment) =>
                        void handleRejectRecovery(activeIncidentIdBySat[selectedSat.id], comment)
                      }
                    />
                  </div>
                </div>

                <OperationalLogsConsole logs={logs} selectedSatelliteId={selectedSat.id} />
              </>
            )}
          </div>
        )}

        {activeTab === 'incidents' && (
          <IncidentsView
            incidents={incidents}
            loading={incidentsLoading}
            isFlightDirector={isFlightDirector}
            canWriteFirestore={canWriteFirestore}
            onUpdateStatus={handleUpdateIncidentStatus}
            onApproveIncident={(inc, comment) =>
              executeApprovedRecovery(inc.satellite_id, inc.id, comment)
            }
            onRejectIncident={(inc, comment) => handleRejectRecovery(inc.id, comment)}
            onRerunInvestigation={async (inc) => {
              setActiveIncidentIdBySat((prev) => ({ ...prev, [inc.satellite_id]: inc.id }));
              navigateTab('overview');
              await handleRunDiagnostic(inc.satellite_id, inc.id);
              setTimeout(() => {
                diagnosticSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 120);
            }}
            onDelete={handleDeleteIncident}
            onRefresh={() => void loadIncidents()}
          />
        )}

        {activeTab === 'fleet' && (
          <FleetView
            satellites={satellites}
            selectedSatelliteId={selectedSatId}
            onMonitorSatellite={(id) => {
              setSelectedSatId(id);
              setDiagnostic(null);
              setDiagnosticError(null);
              setResolutionBanner(null);
              navigateTab('overview');
            }}
          />
        )}

        {activeTab === 'operators' && isFlightDirector && (
          <OperatorsView
            operators={operators}
            currentUserId={user.uid}
            loading={operatorsLoading}
            onUpdateOperator={handleUpdateOperator}
            onRefresh={() => void loadOperators()}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MissionControlApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
