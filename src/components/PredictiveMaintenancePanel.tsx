import { useMemo } from 'react';
import { TrendingUp, Clock, CheckCircle2, AlertTriangle, ShieldAlert } from 'lucide-react';
import { analyzePredictiveMaintenance } from '../lib/predictiveEngine.ts';
import type { PredictiveAlert, SatelliteState } from '../types/orbital.ts';

const STATUS_STYLE: Record<
  PredictiveAlert['status'],
  { border: string; badge: string; label: string; icon: typeof AlertTriangle }
> = {
  BREACHED: {
    border: 'border-rose-500/60 bg-rose-950/25',
    badge: 'text-rose-300 bg-rose-950/70 border-rose-500/50',
    label: 'Threshold Breached',
    icon: ShieldAlert,
  },
  DEGRADING: {
    border: 'border-amber-500/55 bg-amber-950/20',
    badge: 'text-amber-300 bg-amber-950/70 border-amber-500/50',
    label: 'Degrading Trend',
    icon: AlertTriangle,
  },
  WATCH: {
    border: 'border-cyan-500/40 bg-cyan-950/15',
    badge: 'text-cyan-300 bg-cyan-950/60 border-cyan-500/40',
    label: 'Early Watch',
    icon: TrendingUp,
  },
  STABLE: {
    border: 'border-slate-800 bg-[#080C14]',
    badge: 'text-emerald-300 bg-emerald-950/50 border-emerald-500/40',
    label: 'Stable',
    icon: CheckCircle2,
  },
};

export function PredictiveMaintenancePanel({ satellite }: { satellite: SatelliteState }) {
  const alerts = useMemo(() => analyzePredictiveMaintenance(satellite), [satellite]);
  const warningCount = alerts.filter((a) => a.status !== 'STABLE').length;

  return (
    <section className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">
            Predictive Health &amp; Degradation
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Rolling linear slope &amp; moving average analysis predicting faults before hard threshold breach.
          </p>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-300">
          {warningCount > 0 ? (
            <span className="text-amber-300">{warningCount} active trend alerts</span>
          ) : (
            <span className="text-emerald-400">All subsystems stable</span>
          )}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {alerts.map((alert) => {
          const style = STATUS_STYLE[alert.status];
          const Icon = style.icon;
          const sign = alert.slope_per_hour > 0 ? '+' : '';
          return (
            <article key={alert.id} className={`p-3.5 rounded-md border space-y-2 ${style.border}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  <h4 className="text-xs font-semibold text-white truncate">{alert.metric}</h4>
                </div>
                <span className={`px-1.5 py-0.5 text-[10px] font-mono border rounded shrink-0 ${style.badge}`}>
                  {style.label}
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{alert.message}</p>

              <dl className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/70 text-[11px] font-mono tabular-nums">
                <div>
                  <dt className="text-slate-500">Current / MA</dt>
                  <dd className="text-slate-200 mt-0.5">
                    {alert.current_value} / {alert.moving_avg} {alert.unit}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Slope (/hr)</dt>
                  <dd className="text-slate-200 mt-0.5">
                    {sign}
                    {alert.slope_per_hour} {alert.unit}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> ETT
                  </dt>
                  <dd className="text-cyan-300 mt-0.5">{alert.estimated_time_to_threshold}</dd>
                </div>
              </dl>

              <p className="text-[11px] text-slate-400">
                <span className="text-slate-300 font-medium">Preventive action:</span> {alert.recommended_action}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
