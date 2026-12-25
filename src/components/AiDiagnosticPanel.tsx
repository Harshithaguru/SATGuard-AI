import { useState } from 'react';
import {
  Sparkles,
  Loader2,
  BookmarkPlus,
  CheckCircle2,
  AlertCircle,
  CheckSquare,
  Square,
  ShieldCheck,
  XCircle,
  FileText,
  Gauge,
  TrendingDown,
  Sun,
  Moon,
} from 'lucide-react';
import {
  getAiEngineBadgeLabel,
  type DiagnosticResult,
  type IncidentStatus,
  type SatelliteState,
} from '../types/orbital.ts';

interface AiDiagnosticPanelProps {
  satellite: SatelliteState;
  diagnostic: DiagnosticResult | null;
  diagnosing: boolean;
  diagnosticError: string | null;
  savingIncident: boolean;
  approvingRecovery: boolean;
  saveFeedback: string | null;
  resolutionBanner: string | null;
  isFlightDirector: boolean;
  canWriteFirestore: boolean;
  onRunDiagnostic: () => void;
  onSaveIncident: (status: IncidentStatus) => void;
  onApproveRecovery: (comment: string) => void;
  onRejectRecovery: (comment: string) => void;
}

const SEVERITY_BADGE: Record<DiagnosticResult['severity_level'], string> = {
  CRITICAL: 'bg-rose-950/70 border-rose-500/60 text-rose-200',
  HIGH: 'bg-amber-950/70 border-amber-500/60 text-amber-200',
  MEDIUM: 'bg-cyan-950/60 border-cyan-500/50 text-cyan-200',
  LOW: 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200',
};

export function AiDiagnosticPanel({
  satellite,
  diagnostic,
  diagnosing,
  diagnosticError,
  savingIncident,
  approvingRecovery,
  saveFeedback,
  resolutionBanner,
  isFlightDirector,
  canWriteFirestore,
  onRunDiagnostic,
  onSaveIncident,
  onApproveRecovery,
  onRejectRecovery,
}: AiDiagnosticPanelProps) {
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [approvalComment, setApprovalComment] = useState('');
  const [rejectionError, setRejectionError] = useState<string | null>(null);

  const toggleStep = (index: number) => {
    setCheckedSteps((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  const severityBar = (score: number) => {
    if (score >= 80) return 'bg-rose-500';
    if (score >= 60) return 'bg-amber-500';
    if (score >= 35) return 'bg-cyan-500';
    return 'bg-emerald-500';
  };

  const hasActiveFault = satellite.active_fault !== 'NONE';

  return (
    <section className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-white">
              Evidence-Backed AI Diagnostic Report
            </h3>
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-300">
              Simulated Telemetry
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Correlates live telemetry windows and operational logs for{' '}
            <span className="font-mono text-slate-200">{satellite.id}</span> into a structured root-cause report.
          </p>
        </div>

        <button
          type="button"
          disabled={diagnosing}
          onClick={() => {
            setCheckedSteps({});
            onRunDiagnostic();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {diagnosing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Investigating...
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              {hasActiveFault ? 'Run AI Investigation' : 'Run Health Diagnostic'}
            </>
          )}
        </button>
      </div>

      {resolutionBanner && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-emerald-950/50 border border-emerald-500/50 rounded-md text-xs font-semibold text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{resolutionBanner}</span>
        </div>
      )}

      {diagnosticError && (
        <div className="flex items-start gap-2.5 p-3.5 bg-rose-950/40 border border-rose-500/40 rounded-md text-xs text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{diagnosticError}</span>
        </div>
      )}

      {!diagnostic && !diagnosing && !diagnosticError && (
        <div className="py-10 px-4 text-center border border-dashed border-slate-800 rounded-md bg-[#080C14]/60 space-y-2">
          <p className="text-sm font-medium text-slate-200">
            No investigation report generated for this telemetry window
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
            Inject a fault or start the one-click demo scenario, then run an AI Investigation to inspect abnormal parameters, trend deltas, cited evidence, confidence bounds, and the recovery playbook.
          </p>
        </div>
      )}

      {diagnosing && (
        <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs bg-[#080C14]/60 border border-slate-800 rounded-md">
          <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          <span>Evaluating subsystem deviations, trend slopes, and operational log citations...</span>
        </div>
      )}

      {diagnostic && !diagnosing && (
        <div className="space-y-4">
          {/* Header Summary Card */}
          <div className="p-4 bg-[#080C14] border border-slate-800 rounded-md space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-mono">
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${SEVERITY_BADGE[diagnostic.severity_level]}`}
                >
                  {diagnostic.severity_level} · {diagnostic.severity_score}/100
                </span>
                <span className="text-cyan-300">{diagnostic.affected_subsystem}</span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-300">{diagnostic.anomaly_type}</span>
              </div>
              <span
                className={`inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded border ${
                  diagnostic.source === 'gemini-helium'
                    ? 'bg-cyan-950/60 border-cyan-500/40 text-cyan-200'
                    : 'bg-amber-950/60 border-amber-500/40 text-amber-200'
                }`}
              >
                {getAiEngineBadgeLabel(diagnostic.source)}
              </span>
            </div>

            {diagnostic.orbital_phase && (
              <div className="flex items-center gap-1.5 text-[11px] font-mono">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                    diagnostic.orbital_phase === 'ECLIPSE'
                      ? 'bg-indigo-950/60 border-indigo-400/50 text-indigo-200'
                      : 'bg-sky-950/50 border-sky-400/40 text-sky-200'
                  }`}
                >
                  {diagnostic.orbital_phase === 'ECLIPSE' ? (
                    <Moon className="w-3 h-3" />
                  ) : (
                    <Sun className="w-3 h-3" />
                  )}
                  Orbital Context: {diagnostic.orbital_phase === 'ECLIPSE' ? 'Eclipse' : 'Sunlit'}
                </span>
              </div>
            )}

            <p className="text-sm font-medium text-white leading-snug">
              {diagnostic.fault_summary}
            </p>

            <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full ${severityBar(diagnostic.severity_score)} transition-all duration-300`}
                style={{ width: `${Math.min(100, Math.max(4, diagnostic.severity_score))}%` }}
              />
            </div>

            {diagnostic.model_note && (
              <p className="text-[11px] text-amber-300/90 pt-0.5">{diagnostic.model_note}</p>
            )}
          </div>

          {/* 3-Column Evidence Metrics: Abnormal Parameter, History Change, Confidence */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 bg-[#080C14] border border-slate-800 rounded-md space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>Abnormal Parameter</span>
              </div>
              <p className="text-xs font-semibold text-white">{diagnostic.abnormal_parameter.metric}</p>
              <p className="text-xs font-mono text-rose-300 tabular-nums">
                {diagnostic.abnormal_parameter.current_value}{' '}
                <span className="text-slate-500">({diagnostic.abnormal_parameter.deviation})</span>
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                Nominal: {diagnostic.abnormal_parameter.nominal_range}
              </p>
            </div>

            <div className="p-3 bg-[#080C14] border border-slate-800 rounded-md space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <TrendingDown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Telemetry History Change</span>
              </div>
              <p className="text-xs font-semibold text-amber-200 font-mono tabular-nums">
                {diagnostic.telemetry_history_change.delta_value}
              </p>
              <p className="text-[11px] text-slate-300 leading-snug">
                {diagnostic.telemetry_history_change.summary}
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                Window: {diagnostic.telemetry_history_change.window_label}
              </p>
            </div>

            <div className="p-3 bg-[#080C14] border border-slate-800 rounded-md space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Gauge className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Uncertainty &amp; Confidence</span>
              </div>
              <p className="text-xs font-semibold text-cyan-200 font-mono tabular-nums">
                {diagnostic.uncertainty_confidence.level} ({diagnostic.uncertainty_confidence.score_pct}%)
              </p>
              <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-cyan-400"
                  style={{ width: `${Math.min(100, Math.max(5, diagnostic.uncertainty_confidence.score_pct))}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                Confirm via: {diagnostic.uncertainty_confidence.confirmation_needed}
              </p>
            </div>
          </div>

          {/* Probable Root Causes (Ranked) */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-300">Probable Root Cause(s)</h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              {diagnostic.root_cause_explanation}
            </p>
            <div className="space-y-1.5">
              {diagnostic.probable_root_causes.map((rc) => (
                <div
                  key={`${rc.rank}-${rc.cause}`}
                  className="p-2.5 bg-[#080C14] border border-slate-800/80 rounded-md flex items-start gap-2.5 text-xs"
                >
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 shrink-0">
                    #{rc.rank}
                  </span>
                  <div className="space-y-0.5">
                    <p className="font-medium text-slate-100">{rc.cause}</p>
                    <p className="text-slate-400 leading-relaxed">{rc.rationale}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Supporting Telemetry & Log Evidence */}
          {diagnostic.supporting_evidence.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <h4>Supporting Telemetry &amp; Log Evidence</h4>
              </div>
              <div className="bg-[#06090F] border border-slate-800/90 rounded-md divide-y divide-slate-800/60 max-h-40 overflow-y-auto font-mono text-[11px]">
                {diagnostic.supporting_evidence.map((ev, idx) => (
                  <div key={`${ev.timestamp}-${idx}`} className="px-3 py-2 flex items-start gap-2.5">
                    <span
                      className={`shrink-0 px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                        ev.source === 'LOG'
                          ? 'bg-rose-950/60 text-rose-300 border border-rose-500/40'
                          : 'bg-cyan-950/60 text-cyan-300 border border-cyan-500/40'
                      }`}
                    >
                      {ev.source}
                    </span>
                    <span className="text-slate-500 shrink-0 tabular-nums">
                      {ev.timestamp.slice(11, 19) || ev.timestamp}
                    </span>
                    <span className="text-slate-300 leading-relaxed break-words">{ev.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recovery Checklist */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <h4 className="font-semibold text-slate-300">Recommended Recovery Actions</h4>
              <span className="font-mono text-slate-400 tabular-nums">
                Est. {diagnostic.estimated_recovery_minutes} min
              </span>
            </div>

            <ol className="space-y-1.5">
              {diagnostic.recommended_actions.map((step, idx) => {
                const done = Boolean(checkedSteps[idx]);
                return (
                  <li key={`${idx}-${step.slice(0, 12)}`}>
                    <button
                      type="button"
                      onClick={() => toggleStep(idx)}
                      className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-md border text-xs transition-colors cursor-pointer ${
                        done
                          ? 'bg-emerald-950/25 border-emerald-500/30 text-slate-400 line-through'
                          : 'bg-[#080C14] border-slate-800/80 text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {done ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      )}
                      <span className="font-mono text-slate-500 shrink-0">{idx + 1}.</span>
                      <span className="leading-relaxed">{step}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Flight Director Approval Gate */}
          <div className="p-3.5 bg-[#080C14] border border-slate-800 rounded-md space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                Flight Director Recovery Approval
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {isFlightDirector ? 'Authorized to approve & execute' : 'Read-only (Analyst role)'}
              </span>
            </div>

            {isFlightDirector && (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={approvalComment}
                  onChange={(e) => {
                    setApprovalComment(e.target.value);
                    if (rejectionError) setRejectionError(null);
                  }}
                  placeholder="Approval note or required rejection reason (e.g., Need cell-string shunt check before load shed)"
                  className="w-full px-3 py-2 bg-[#06090F] border border-slate-800 rounded-md text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                {rejectionError && (
                  <p className="text-[11px] text-rose-300 font-medium">{rejectionError}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {isFlightDirector && (
                <>
                  <button
                    type="button"
                    disabled={approvingRecovery || !hasActiveFault}
                    onClick={() => {
                      setRejectionError(null);
                      onApproveRecovery(
                        approvalComment.trim() ||
                          `Approved AI recovery playbook for ${satellite.id} (${diagnostic.anomaly_type}).`
                      );
                      setApprovalComment('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-500 text-slate-950 rounded-md hover:bg-emerald-400 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {approvingRecovery ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    Approve &amp; Execute Recovery
                  </button>

                  <button
                    type="button"
                    disabled={approvingRecovery}
                    onClick={() => {
                      const reason = approvalComment.trim();
                      if (reason.length < 4) {
                        setRejectionError('Please enter a short rejection reason (at least 4 characters).');
                        return;
                      }
                      setRejectionError(null);
                      onRejectRecovery(reason);
                      setApprovalComment('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0D121C] border border-rose-500/40 text-rose-200 rounded-md hover:bg-rose-950/40 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject &amp; Return to Investigating
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={savingIncident || !canWriteFirestore}
                onClick={() => onSaveIncident('AWAITING_APPROVAL')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0D121C] border border-slate-700 text-slate-100 rounded-md hover:border-cyan-500/60 hover:text-cyan-200 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingIncident ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5" />
                )}
                Save Report to Audit Log
              </button>

              {saveFeedback && (
                <span className="text-xs text-emerald-400 font-medium">{saveFeedback}</span>
              )}
            </div>

            {!canWriteFirestore && (
              <p className="text-[11px] text-amber-300/90">
                Verify your email address to persist incident reports and approval records in Firestore.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
