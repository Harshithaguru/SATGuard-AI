import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  ShieldCheck,
  XCircle,
  Clock,
  Activity,
  Sparkles,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from 'recharts';
import {
  getAiEngineBadgeLabel,
  getSatelliteProfile,
  INCIDENT_STATUS_FLOW,
  type IncidentSeverity,
  type IncidentStatus,
  type SavedAiIncident,
  type TelemetryPoint,
} from '../types/orbital.ts';

interface IncidentsViewProps {
  incidents: SavedAiIncident[];
  loading: boolean;
  isFlightDirector: boolean;
  canWriteFirestore: boolean;
  onUpdateStatus: (incidentId: string, status: IncidentStatus) => Promise<void>;
  onApproveIncident: (incident: SavedAiIncident, comment: string) => Promise<void>;
  onRejectIncident: (incident: SavedAiIncident, comment: string) => Promise<void>;
  onRerunInvestigation: (incident: SavedAiIncident) => Promise<void>;
  onDelete: (incidentId: string) => Promise<void>;
  onRefresh: () => void;
}

const STATUS_META: Record<IncidentStatus, { label: string; shortLabel: string; className: string }> = {
  OPEN: {
    label: 'Open',
    shortLabel: 'OPEN',
    className: 'bg-rose-950/60 border-rose-500/50 text-rose-300',
  },
  INVESTIGATING: {
    label: 'Investigating',
    shortLabel: 'INVESTIGATING',
    className: 'bg-cyan-950/60 border-cyan-500/50 text-cyan-300',
  },
  AWAITING_APPROVAL: {
    label: 'Awaiting Approval',
    shortLabel: 'AWAITING APPROVAL',
    className: 'bg-amber-950/60 border-amber-500/50 text-amber-300',
  },
  RECOVERY_EXECUTED: {
    label: 'Recovery Executed',
    shortLabel: 'RECOVERY EXECUTED',
    className: 'bg-sky-950/60 border-sky-500/50 text-sky-300',
  },
  RESOLVED: {
    label: 'Resolved',
    shortLabel: 'RESOLVED',
    className: 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300',
  },
};

const SEVERITY_META: Record<IncidentSeverity, string> = {
  CRITICAL: 'text-rose-300 border-rose-500/60 bg-rose-950/60',
  HIGH: 'text-amber-300 border-amber-500/60 bg-amber-950/60',
  MEDIUM: 'text-cyan-300 border-cyan-500/50 bg-cyan-950/50',
  LOW: 'text-emerald-300 border-emerald-500/50 bg-emerald-950/50',
};

type CompareMetric = 'battery_voltage' | 'solar_array_temp' | 'wheel_vibration_g' | 'link_margin_db';

const COMPARE_METRICS: Array<{ key: CompareMetric; label: string; unit: string }> = [
  { key: 'battery_voltage', label: 'Battery Bus', unit: 'V' },
  { key: 'solar_array_temp', label: 'Solar Temp', unit: '°C' },
  { key: 'wheel_vibration_g', label: 'Wheel Vib', unit: 'g' },
  { key: 'link_margin_db', label: 'Link Margin', unit: 'dB' },
];

function buildComparisonSeries(
  before: TelemetryPoint[] | undefined,
  after: TelemetryPoint[] | undefined,
  metric: CompareMetric
) {
  const b = before || [];
  const a = after || [];
  const maxLen = Math.max(b.length, a.length);
  if (maxLen === 0) return [];
  return Array.from({ length: maxLen }, (_, idx) => ({
    step: `T+${idx + 1}`,
    before: b[idx] ? Number(b[idx][metric].toFixed(metric === 'wheel_vibration_g' ? 3 : 2)) : null,
    after: a[idx] ? Number(a[idx][metric].toFixed(metric === 'wheel_vibration_g' ? 3 : 2)) : null,
  }));
}

export function IncidentsView({
  incidents,
  loading,
  isFlightDirector,
  canWriteFirestore,
  onUpdateStatus,
  onApproveIncident,
  onRejectIncident,
  onRerunInvestigation,
  onDelete,
  onRefresh,
}: IncidentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | IncidentStatus>('ALL');
  const [satelliteFilter, setSatelliteFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(() => incidents[0]?.id ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [commentById, setCommentById] = useState<Record<string, string>>({});
  const [rejectErrorById, setRejectErrorById] = useState<Record<string, string>>({});
  const [compareMetric, setCompareMetric] = useState<CompareMetric>('battery_voltage');

  const satelliteIds = useMemo(() => {
    const ids = new Set(incidents.map((i) => i.satellite_id));
    return ['ALL', ...Array.from(ids).sort()];
  }, [incidents]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (statusFilter !== 'ALL' && inc.status !== statusFilter) return false;
      if (satelliteFilter !== 'ALL' && inc.satellite_id !== satelliteFilter) return false;
      if (
        q &&
        !inc.summary.toLowerCase().includes(q) &&
        !inc.ai_explanation.toLowerCase().includes(q) &&
        !inc.anomaly_type.toLowerCase().includes(q) &&
        !inc.satellite_id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [incidents, statusFilter, satelliteFilter, search]);

  const openCount = incidents.filter((i) => i.status !== 'RESOLVED').length;
  const resolvedCount = incidents.filter((i) => i.status === 'RESOLVED').length;

  const runAction = async (id: string, fn: () => Promise<void>, fallbackMsg: string) => {
    setBusyId(id);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : fallbackMsg);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
              Incident Lifecycle &amp; Audit Trail
            </h1>
            <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-300">
              SIMULATED TELEMETRY
            </span>
          </div>
          <p className="text-sm text-slate-400 mt-1 tabular-nums">
            {openCount} Active · {resolvedCount} Resolved · Full root-cause history, timelines &amp; Flight Director approvals
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="px-3.5 py-2 text-xs font-medium bg-[#0D121C] border border-slate-800 text-slate-300 rounded-md hover:border-slate-600 hover:text-white transition-colors cursor-pointer"
        >
          Refresh Archive
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-[#0D121C] border border-slate-800 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search root-cause archive, anomaly type, or satellite..."
            className="w-full pl-9 pr-3 py-2 bg-[#080C14] border border-slate-800 rounded-md text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>

        <select
          aria-label="Filter by satellite"
          value={satelliteFilter}
          onChange={(e) => setSatelliteFilter(e.target.value)}
          className="px-3 py-2 bg-[#080C14] border border-slate-800 rounded-md text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
        >
          {satelliteIds.map((sat) => (
            <option key={sat} value={sat}>
              {sat === 'ALL' ? 'All Satellites' : sat}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | IncidentStatus)}
          className="px-3 py-2 bg-[#080C14] border border-slate-800 rounded-md text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
        >
          <option value="ALL">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="INVESTIGATING">Investigating</option>
          <option value="AWAITING_APPROVAL">Awaiting Approval</option>
          <option value="RECOVERY_EXECUTED">Recovery Executed</option>
          <option value="RESOLVED">Resolved</option>
        </select>
      </div>

      {actionError && (
        <div className="p-3 bg-rose-950/40 border border-rose-500/40 rounded-md text-xs text-rose-200">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400 bg-[#0D121C] border border-slate-800 rounded-lg">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          Loading incident audit archive...
        </div>
      ) : visible.length === 0 ? (
        <div className="py-16 px-6 text-center bg-[#0D121C] border border-slate-800 rounded-lg space-y-2">
          <p className="text-sm font-medium text-slate-200">No matching incidents found</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Inject a fault or run the guided one-click demo on the Overview console to generate incidents, timelines, approval audits, and before-and-after telemetry comparisons.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((inc) => {
            const expanded = expandedId === inc.id;
            const busy = busyId === inc.id;
            const isResolved = inc.status === 'RESOLVED';
            const statusMeta = STATUS_META[inc.status];
            const currentStageIdx = INCIDENT_STATUS_FLOW.indexOf(inc.status);
            const hasRejection = Boolean(inc.approvals?.some((a) => a.decision === 'REJECTED'));
            const profile = getSatelliteProfile(inc.satellite_id);
            const comparisonData = buildComparisonSeries(inc.before_window, inc.after_window, compareMetric);
            const activeMetricMeta = COMPARE_METRICS.find((m) => m.key === compareMetric)!;

            return (
              <article
                key={inc.id}
                className="bg-[#0D121C] border border-slate-800 rounded-lg overflow-hidden"
              >
                <div className="p-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-2 flex-1 min-w-[260px]">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className={`px-2 py-0.5 rounded border font-semibold ${statusMeta.className}`}>
                        {statusMeta.label}
                      </span>
                      <span className={`px-2 py-0.5 rounded border font-semibold ${SEVERITY_META[inc.severity_level]}`}>
                        {inc.severity_level} ({inc.severity_score}/100)
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] ${
                          inc.source === 'gemini-helium'
                            ? 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
                            : 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                        }`}
                      >
                        {getAiEngineBadgeLabel(inc.source)}
                      </span>
                      <span className="text-cyan-400">{inc.satellite_id}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-300">{inc.anomaly_type}</span>
                    </div>

                    <h2 className="font-display text-sm font-semibold text-white">{inc.summary}</h2>

                    {inc.resolution_banner && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-950/60 border border-emerald-500/40 text-xs font-semibold text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{inc.resolution_banner}</span>
                      </div>
                    )}

                    <p className="text-xs text-slate-400">
                      Last updated by {inc.reviewed_by_name} ·{' '}
                      {new Date(inc.created_at).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isResolved && (inc.status === 'OPEN' || inc.status === 'INVESTIGATING') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            inc.id,
                            () => onRerunInvestigation(inc),
                            'Unable to run AI investigation.'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {hasRejection ? 'Re-run AI Investigation' : 'Run AI Investigation'}
                      </button>
                    )}

                    {!isResolved && isFlightDirector && inc.status === 'RECOVERY_EXECUTED' && canWriteFirestore && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            inc.id,
                            () => onUpdateStatus(inc.id, 'RESOLVED'),
                            'Unable to resolve incident.'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-950/50 border border-emerald-500/40 text-emerald-200 rounded-md hover:bg-emerald-900/50 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Resolved
                      </button>
                    )}

                    {isResolved && isFlightDirector && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            inc.id,
                            () => onUpdateStatus(inc.id, 'OPEN'),
                            'Unable to reopen incident.'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#080C14] border border-slate-700 text-slate-300 rounded-md hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen
                      </button>
                    )}

                    {isFlightDirector && !inc.id.startsWith('local-') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(inc.id, () => onDelete(inc.id), 'Unable to delete incident.')
                        }
                        aria-label="Delete incident report"
                        className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : inc.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-200 bg-[#080C14] border border-slate-800 rounded-md hover:border-slate-600 transition-colors cursor-pointer"
                    >
                      <span>{expanded ? 'Hide Audit' : 'Inspect Audit'}</span>
                      {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-5 pb-5 pt-4 border-t border-slate-800/80 bg-[#080C14]/70 space-y-5">
                    {/* 5-Stage Incident Lifecycle Stepper */}
                    <div className="p-4 bg-[#0D121C] border border-slate-800 rounded-md space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-white">Incident Lifecycle State Machine</h3>
                        {hasRejection && inc.status === 'INVESTIGATING' && (
                          <span className="text-[11px] font-mono text-amber-300">
                            Returned to INVESTIGATING after Director rejection
                          </span>
                        )}
                      </div>
                      <ol className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        {INCIDENT_STATUS_FLOW.map((stage, idx) => {
                          const completed = idx < currentStageIdx || inc.status === 'RESOLVED';
                          const current = idx === currentStageIdx && inc.status !== 'RESOLVED';
                          return (
                            <li
                              key={stage}
                              className={`px-2.5 py-2 rounded-md border text-[10px] font-mono flex items-center gap-1.5 ${
                                completed
                                  ? 'bg-emerald-950/40 border-emerald-500/45 text-emerald-300'
                                  : current
                                    ? 'bg-cyan-950/60 border-cyan-400/70 text-cyan-200 font-semibold'
                                    : 'bg-[#080C14] border-slate-800 text-slate-500'
                              }`}
                            >
                              <span className="shrink-0">
                                {completed ? '✓' : `${idx + 1}.`}
                              </span>
                              <span className="truncate">{STATUS_META[stage].shortLabel}</span>
                            </li>
                          );
                        })}
                      </ol>
                    </div>

                    {/* Root cause & playbook */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-2 p-4 bg-[#0D121C] border border-slate-800 rounded-md">
                        <h3 className="text-xs font-semibold text-white">Root-Cause Analysis</h3>
                        <p className="text-xs text-slate-300 leading-relaxed">{inc.ai_explanation}</p>
                        {inc.diagnostic?.uncertainty_confidence && (
                          <p className="text-[11px] font-mono text-cyan-300 pt-1">
                            Confidence: {inc.diagnostic.uncertainty_confidence.level} (
                            {inc.diagnostic.uncertainty_confidence.score_pct}%)
                          </p>
                        )}
                      </div>

                      <div className="space-y-2 p-4 bg-[#0D121C] border border-slate-800 rounded-md">
                        <h3 className="text-xs font-semibold text-white">Recovery Playbook</h3>
                        <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300 leading-relaxed">
                          {inc.recommended_actions.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    </div>

                    {/* Before-and-After Telemetry Comparison Chart */}
                    <div className="p-4 bg-[#0D121C] border border-slate-800 rounded-md space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Activity className="w-4 h-4 text-cyan-400" />
                          <h3 className="text-xs font-semibold text-white">
                            Before-and-After Telemetry Comparison
                          </h3>
                          <span className="text-[10px] font-mono text-amber-300">
                            · SIMULATED ({profile.name})
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {COMPARE_METRICS.map((m) => (
                            <button
                              key={m.key}
                              type="button"
                              onClick={() => setCompareMetric(m.key)}
                              className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                                compareMetric === m.key
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                                  : 'text-slate-400 border border-slate-800 hover:text-slate-200'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {comparisonData.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">
                          Before/after telemetry windows populate automatically when you inject a fault and approve recovery in this session.
                        </p>
                      ) : (
                        <div className="h-[220px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={comparisonData} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                              <XAxis dataKey="step" stroke="#64748b" tick={{ fontSize: 11 }} />
                              <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: '#0B0F18',
                                  borderColor: '#334155',
                                  fontSize: '12px',
                                }}
                                formatter={(val) => [`${val} ${activeMetricMeta.unit}`, '']}
                              />
                              <Legend wrapperStyle={{ fontSize: '11px' }} />
                              <Line
                                type="monotone"
                                dataKey="before"
                                name="During Fault (Before)"
                                stroke="#f43f5e"
                                strokeWidth={2}
                                dot={{ r: 3 }}
                                connectNulls
                              />
                              <Line
                                type="monotone"
                                dataKey="after"
                                name="Post-Recovery (After)"
                                stroke="#10b981"
                                strokeWidth={2}
                                dot={{ r: 3 }}
                                connectNulls
                              />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>

                    {/* Timeline & Approval History */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Incident Timeline */}
                      <div className="p-4 bg-[#0D121C] border border-slate-800 rounded-md space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                          <Clock className="w-3.5 h-3.5 text-cyan-400" />
                          <h3>Incident Timeline</h3>
                        </div>
                        {!inc.timeline || inc.timeline.length === 0 ? (
                          <p className="text-xs text-slate-500">No timeline events recorded yet.</p>
                        ) : (
                          <ol className="space-y-2 border-l border-slate-700 pl-3 ml-1">
                            {inc.timeline.map((evt) => (
                              <li key={evt.id} className="text-xs space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                                  <span className="text-cyan-300 font-semibold">{evt.event_type}</span>
                                  <span className="text-slate-500">
                                    {new Date(evt.created_at).toLocaleTimeString()}
                                  </span>
                                </div>
                                <p className="text-slate-300">{evt.message}</p>
                                <p className="text-[11px] text-slate-500">
                                  {evt.actor_name} ({evt.actor_role})
                                </p>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>

                      {/* Immutable Flight Director Approval History */}
                      <div className="p-4 bg-[#0D121C] border border-slate-800 rounded-md space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          <h3>Approval History (Immutable Audit Log)</h3>
                        </div>

                        {!inc.approvals || inc.approvals.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            No Flight Director decision recorded for this incident yet.
                          </p>
                        ) : (
                          <ul className="space-y-2">
                            {inc.approvals.map((apr) => (
                              <li
                                key={apr.id}
                                className="p-2.5 rounded-md bg-[#080C14] border border-slate-800 text-xs space-y-1"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                                  <span
                                    className={
                                      apr.decision === 'APPROVED'
                                        ? 'text-emerald-400 font-semibold'
                                        : 'text-rose-400 font-semibold'
                                    }
                                  >
                                    {apr.decision}
                                  </span>
                                  <span className="text-slate-500">
                                    {new Date(apr.created_at).toLocaleString()}
                                  </span>
                                </div>
                                <p className="text-slate-200 font-medium">
                                  {apr.operator_name}{' '}
                                  <span className="text-slate-500 font-mono text-[11px]">
                                    ({apr.role} · UID: {apr.operator_uid.slice(0, 8)}…)
                                  </span>
                                </p>
                                {apr.comment && <p className="text-slate-400">{apr.comment}</p>}
                              </li>
                            ))}
                          </ul>
                        )}

                        {isFlightDirector && !isResolved && (
                          <div className="pt-2 border-t border-slate-800/80 space-y-2">
                            <input
                              type="text"
                              value={commentById[inc.id] || ''}
                              onChange={(e) => {
                                setCommentById((prev) => ({ ...prev, [inc.id]: e.target.value }));
                                if (rejectErrorById[inc.id]) {
                                  setRejectErrorById((prev) => ({ ...prev, [inc.id]: '' }));
                                }
                              }}
                              placeholder="Approval note or required rejection reason..."
                              className="w-full px-3 py-1.5 bg-[#06090F] border border-slate-800 rounded text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                            />
                            {rejectErrorById[inc.id] && (
                              <p className="text-[11px] text-rose-300 font-medium">
                                {rejectErrorById[inc.id]}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    inc.id,
                                    async () => {
                                      setRejectErrorById((prev) => ({ ...prev, [inc.id]: '' }));
                                      await onApproveIncident(
                                        inc,
                                        (commentById[inc.id] || '').trim() ||
                                          'Approved recovery playbook from Incident Audit Trail.'
                                      );
                                      setCommentById((prev) => ({ ...prev, [inc.id]: '' }));
                                    },
                                    'Unable to approve incident.'
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500 text-slate-950 rounded hover:bg-emerald-400 cursor-pointer disabled:opacity-50"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Approve &amp; Execute Recovery
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  const reason = (commentById[inc.id] || '').trim();
                                  if (reason.length < 4) {
                                    setRejectErrorById((prev) => ({
                                      ...prev,
                                      [inc.id]: 'Please enter a short rejection reason (at least 4 characters).',
                                    }));
                                    return;
                                  }
                                  void runAction(
                                    inc.id,
                                    async () => {
                                      setRejectErrorById((prev) => ({ ...prev, [inc.id]: '' }));
                                      await onRejectIncident(inc, reason);
                                      setCommentById((prev) => ({ ...prev, [inc.id]: '' }));
                                    },
                                    'Unable to record rejection.'
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#080C14] border border-rose-500/40 text-rose-200 rounded hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Reject (Return to Investigating)
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
