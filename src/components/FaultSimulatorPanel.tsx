import { Flame, BatteryWarning, Activity, RadioTower, ShieldCheck, Loader2 } from 'lucide-react';
import { FAULT_CATALOG, type FaultType, type SatelliteState } from '../types/orbital.ts';

interface FaultSimulatorPanelProps {
  satellite: SatelliteState;
  isFlightDirector: boolean;
  busyFault: string | null;
  onInjectFault: (faultType: Exclude<FaultType, 'NONE'>) => void;
  onRecover: () => void;
}

const FAULT_ICONS: Record<Exclude<FaultType, 'NONE'>, typeof Flame> = {
  THERMAL_RUNAWAY: Flame,
  BATTERY_DRAIN: BatteryWarning,
  REACTION_WHEEL_VIBRATION: Activity,
  COMMS_BLACKOUT: RadioTower,
};

export function FaultSimulatorPanel({
  satellite,
  isFlightDirector,
  busyFault,
  onInjectFault,
  onRecover,
}: FaultSimulatorPanelProps) {
  const hasFault = satellite.active_fault !== 'NONE';

  return (
    <section className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">Simulate Fault</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Inject live orbital anomalies on <span className="font-mono text-slate-200">{satellite.id}</span> to trigger telemetry spikes, critical event logs, and alert banners.
          </p>
        </div>

        <button
          type="button"
          disabled={!hasFault || !isFlightDirector || busyFault !== null}
          onClick={onRecover}
          title={isFlightDirector ? 'Restore satellite to nominal baseline' : 'Requires Flight Director role'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed bg-emerald-950/50 border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/50"
        >
          {busyFault === 'RECOVER' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5" />
          )}
          Restore Nominal
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {FAULT_CATALOG.map((item) => {
          const Icon = FAULT_ICONS[item.type];
          const isActive = satellite.active_fault === item.type;
          const isBusy = busyFault === item.type;
          return (
            <button
              key={item.type}
              type="button"
              disabled={busyFault !== null}
              onClick={() => onInjectFault(item.type)}
              className={`text-left p-3.5 rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                isActive
                  ? 'bg-rose-950/45 border-rose-500/70 text-rose-100'
                  : 'bg-[#080C14] border-slate-800 hover:border-amber-500/50 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-semibold">
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
                  ) : (
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-rose-400' : 'text-amber-400'}`}
                    />
                  )}
                  {item.label}
                </span>
                <span className="font-mono text-[11px] text-slate-400 shrink-0">
                  {isActive ? 'Active' : item.subsystem}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1.5 leading-snug">{item.shortDesc}</p>
            </button>
          );
        })}
      </div>

      {!isFlightDirector && (
        <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/80">
          Your role is Telemetry Analyst: you can trigger simulations and generate AI diagnostics, while recovery commands require Flight Director clearance.
        </p>
      )}
    </section>
  );
}
