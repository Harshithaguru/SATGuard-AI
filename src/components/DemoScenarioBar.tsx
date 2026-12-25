import { CheckCircle2, Loader2, Play, RotateCcw, ShieldCheck, Sparkles, ArrowRight } from 'lucide-react';

interface DemoScenarioBarProps {
  demoStep: 0 | 1 | 2 | 3;
  busy: boolean;
  isFlightDirector: boolean;
  syncedFromFirestore: boolean;
  onStartDemoFault: () => void;
  onRunDemoDiagnostic: () => void;
  onApproveDemoRecovery: () => void;
  onResetDemo: () => void;
  onViewIncidents: () => void;
}

export function DemoScenarioBar({
  demoStep,
  busy,
  isFlightDirector,
  syncedFromFirestore,
  onStartDemoFault,
  onRunDemoDiagnostic,
  onApproveDemoRecovery,
  onResetDemo,
  onViewIncidents,
}: DemoScenarioBarProps) {
  return (
    <section className="bg-[#0D121C] border border-cyan-500/35 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-white">
            Guided Demo: SAT-ALPHA-01 Battery Drain
          </span>
          <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-950/70 border border-cyan-500/40 text-cyan-300">
            {syncedFromFirestore ? 'Synced · Reload-Safe' : 'Live Session'}
          </span>
          {demoStep === 3 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/50 text-emerald-300">
              <CheckCircle2 className="w-3 h-3" />
              Mission Health Restored – Simulated
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
          <span className={demoStep >= 1 ? 'text-emerald-400' : 'text-cyan-300 font-semibold'}>
            Step 1: Inject Battery Drain
          </span>
          <ArrowRight className="w-3 h-3 text-slate-600" />
          <span
            className={
              demoStep >= 2
                ? 'text-emerald-400'
                : demoStep === 1
                  ? 'text-cyan-300 font-semibold'
                  : 'text-slate-400'
            }
          >
            Step 2: AI Investigation
          </span>
          <ArrowRight className="w-3 h-3 text-slate-600" />
          <span
            className={
              demoStep >= 3
                ? 'text-emerald-400'
                : demoStep === 2
                  ? 'text-cyan-300 font-semibold'
                  : 'text-slate-400'
            }
          >
            Step 3: Approve Recovery
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {demoStep === 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onStartDemoFault}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-rose-500 text-white rounded-md hover:bg-rose-400 transition-colors cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Start Demo: Inject Battery Drain
          </button>
        )}

        {demoStep === 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={onRunDemoDiagnostic}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 transition-colors cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Step 2: Run AI Investigation
          </button>
        )}

        {demoStep === 2 && isFlightDirector && (
          <button
            type="button"
            disabled={busy}
            onClick={onApproveDemoRecovery}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-500 text-slate-950 rounded-md hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Step 3: Approve &amp; Execute Recovery
          </button>
        )}

        {demoStep === 2 && !isFlightDirector && (
          <span className="text-xs text-amber-300 font-medium">
            Awaiting Flight Director approval
          </span>
        )}

        {demoStep === 3 && (
          <button
            type="button"
            onClick={onViewIncidents}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 rounded-md hover:bg-emerald-900/50 transition-colors cursor-pointer"
          >
            View Before/After Audit
          </button>
        )}

        {isFlightDirector && (
          <button
            type="button"
            disabled={busy}
            onClick={onResetDemo}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#080C14] border border-slate-700 text-slate-300 rounded-md hover:border-slate-500 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo
          </button>
        )}
      </div>
    </section>
  );
}
