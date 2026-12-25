import { useMemo, useState } from 'react';
import { BatteryCharging, Sun, Moon, Compass, RadioTower, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { buildDigitalTwinSubsystems } from '../lib/predictiveEngine.ts';
import type {
  OperationalLogEntry,
  SatelliteState,
  TwinSubsystemId,
  TwinSubsystemState,
} from '../types/orbital.ts';

interface DigitalTwinPanelProps {
  satellite: SatelliteState;
  logs: OperationalLogEntry[];
}

const STATE_PALETTE: Record<
  TwinSubsystemState,
  { fill: string; stroke: string; text: string; badge: string; label: string }
> = {
  NOMINAL: {
    fill: '#064e3b',
    stroke: '#10b981',
    text: 'text-emerald-400',
    badge: 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300',
    label: 'Nominal',
  },
  DEGRADING: {
    fill: '#78350f',
    stroke: '#f59e0b',
    text: 'text-amber-400',
    badge: 'bg-amber-950/60 border-amber-500/50 text-amber-300',
    label: 'Degrading',
  },
  CRITICAL: {
    fill: '#7f1d1d',
    stroke: '#f43f5e',
    text: 'text-rose-400',
    badge: 'bg-rose-950/60 border-rose-500/60 text-rose-200',
    label: 'Abnormal',
  },
};

const SUBSYSTEM_ICON: Record<TwinSubsystemId, typeof BatteryCharging> = {
  BATTERY: BatteryCharging,
  SOLAR_PANELS: Sun,
  REACTION_WHEELS: Compass,
  COMMS_ANTENNA: RadioTower,
};

export function DigitalTwinPanel({ satellite, logs }: DigitalTwinPanelProps) {
  const [selectedId, setSelectedId] = useState<TwinSubsystemId>('BATTERY');
  const subsystems = useMemo(() => buildDigitalTwinSubsystems(satellite), [satellite]);

  const byId = useMemo(() => {
    const map = {} as Record<TwinSubsystemId, (typeof subsystems)[number]>;
    for (const s of subsystems) map[s.id] = s;
    return map;
  }, [subsystems]);

  const active = byId[selectedId] ?? subsystems[0];
  const activeColors = STATE_PALETTE[active.state];
  const ActiveIcon = SUBSYSTEM_ICON[active.id];

  const relatedLogs = useMemo(
    () =>
      logs
        .filter((l) => l.satellite_id === satellite.id && (l.subsystem === active.subsystem || l.severity === 'CRITICAL'))
        .slice(0, 4),
    [logs, satellite.id, active.subsystem]
  );

  const batteryP = STATE_PALETTE[byId.BATTERY.state];
  const solarP = STATE_PALETTE[byId.SOLAR_PANELS.state];
  const wheelP = STATE_PALETTE[byId.REACTION_WHEELS.state];
  const commsP = STATE_PALETTE[byId.COMMS_ANTENNA.state];

  const orbitalPhase = satellite.orbital_phase ?? satellite.latest.orbital_phase ?? 'SUNLIT';
  const isEclipse = orbitalPhase === 'ECLIPSE';

  return (
    <section className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-white">
              Interactive Satellite Digital Twin
            </h3>
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-300">
              SIMULATED TELEMETRY
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                isEclipse
                  ? 'bg-indigo-950/60 border-indigo-400/50 text-indigo-200'
                  : 'bg-sky-950/50 border-sky-400/40 text-sky-200'
              }`}
            >
              {isEclipse ? <Moon className="w-2.5 h-2.5" /> : <Sun className="w-2.5 h-2.5" />}
              {isEclipse ? 'Eclipse' : 'Sunlit'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Click any subsystem on <span className="font-mono text-slate-200">{satellite.id}</span> to inspect live metrics and logs.
          </p>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            Nominal
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            Degrading
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            Abnormal
          </span>
        </div>
      </div>

      {/* Interactive SVG Spacecraft Diagram */}
      <div className="relative bg-[#070A11] border border-slate-800/90 rounded-lg overflow-hidden">
        <div className="absolute top-2.5 right-3 text-[10px] font-mono text-amber-300/90 uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#070A11]/85 border border-amber-500/35">
          SIMULATED TELEMETRY · {isEclipse ? 'ECLIPSE' : 'SUNLIT'}
        </div>
        <svg
          viewBox="0 0 640 270"
          className="w-full h-[240px] sm:h-[260px]"
          role="img"
          aria-label={`Interactive Digital Twin for ${satellite.id}`}
        >
          {/* Subtle orbital grid backdrop */}
          <defs>
            <pattern id="twinGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#162033" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="640" height="270" fill="url(#twinGrid)" />

          {/* Orbital arc */}
          <path
            d="M 40 230 Q 320 185 600 230"
            fill="none"
            stroke="#1e293b"
            strokeWidth="1.2"
            strokeDasharray="5 5"
          />

          {/* Central spacecraft bus frame */}
          <rect
            x="232"
            y="84"
            width="176"
            height="104"
            rx="10"
            fill="#111827"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <text x="320" y="75" textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="IBM Plex Mono">
            {satellite.id} · {satellite.orbit_type} ({satellite.altitude_km.toLocaleString()} km)
          </text>

          {/* Left Solar Wing */}
          <g
            onClick={() => setSelectedId('SOLAR_PANELS')}
            className="cursor-pointer transition-opacity hover:opacity-95"
            role="button"
            tabIndex={0}
            aria-label={`Inspect Solar Panels (${solarP.label})`}
            onKeyDown={(e) => e.key === 'Enter' && setSelectedId('SOLAR_PANELS')}
          >
            <line x1="202" y1="136" x2="232" y2="136" stroke="#64748b" strokeWidth="3" />
            <rect
              x="44"
              y="102"
              width="158"
              height="68"
              rx="6"
              fill={solarP.fill}
              stroke={selectedId === 'SOLAR_PANELS' ? '#38bdf8' : solarP.stroke}
              strokeWidth={selectedId === 'SOLAR_PANELS' ? 2.5 : 1.6}
              className={byId.SOLAR_PANELS.state === 'CRITICAL' ? 'animate-pulse' : ''}
            />
            {[84, 123, 162].map((x) => (
              <line key={x} x1={x} y1="102" x2={x} y2="170" stroke={solarP.stroke} strokeOpacity="0.45" strokeWidth="1" />
            ))}
            <line x1="44" y1="136" x2="202" y2="136" stroke={solarP.stroke} strokeOpacity="0.45" strokeWidth="1" />
            <text x="123" y="191" textAnchor="middle" fill="#cbd5e1" fontSize="11" fontFamily="IBM Plex Mono">
              Solar Array ({byId.SOLAR_PANELS.headline_metric})
            </text>
          </g>

          {/* Right Solar Wing (linked to same SOLAR_PANELS state) */}
          <g
            onClick={() => setSelectedId('SOLAR_PANELS')}
            className="cursor-pointer transition-opacity hover:opacity-95"
          >
            <line x1="408" y1="136" x2="438" y2="136" stroke="#64748b" strokeWidth="3" />
            <rect
              x="438"
              y="102"
              width="158"
              height="68"
              rx="6"
              fill={solarP.fill}
              stroke={selectedId === 'SOLAR_PANELS' ? '#38bdf8' : solarP.stroke}
              strokeWidth={selectedId === 'SOLAR_PANELS' ? 2.5 : 1.6}
              className={byId.SOLAR_PANELS.state === 'CRITICAL' ? 'animate-pulse' : ''}
            />
            {[478, 517, 556].map((x) => (
              <line key={x} x1={x} y1="102" x2={x} y2="170" stroke={solarP.stroke} strokeOpacity="0.45" strokeWidth="1" />
            ))}
            <line x1="438" y1="136" x2="596" y2="136" stroke={solarP.stroke} strokeOpacity="0.45" strokeWidth="1" />
            <text x="517" y="191" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="IBM Plex Mono">
              Wing B · {solarP.label}
            </text>
          </g>

          {/* Battery / EPS Module (Left inside bus) */}
          <g
            onClick={() => setSelectedId('BATTERY')}
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label={`Inspect Battery (${batteryP.label})`}
            onKeyDown={(e) => e.key === 'Enter' && setSelectedId('BATTERY')}
          >
            <rect
              x="246"
              y="98"
              width="70"
              height="76"
              rx="6"
              fill={batteryP.fill}
              stroke={selectedId === 'BATTERY' ? '#38bdf8' : batteryP.stroke}
              strokeWidth={selectedId === 'BATTERY' ? 2.5 : 1.8}
              className={byId.BATTERY.state === 'CRITICAL' ? 'animate-pulse' : ''}
            />
            <text x="281" y="128" textAnchor="middle" fill="#f8fafc" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono">
              BATTERY
            </text>
            <text x="281" y="145" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="IBM Plex Mono">
              {byId.BATTERY.headline_metric}
            </text>
            <text x="281" y="162" textAnchor="middle" fill={batteryP.stroke} fontSize="9" fontFamily="IBM Plex Mono">
              {batteryP.label}
            </text>
          </g>

          {/* Reaction Wheels / ADCS Module (Right inside bus) */}
          <g
            onClick={() => setSelectedId('REACTION_WHEELS')}
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label={`Inspect Reaction Wheels (${wheelP.label})`}
            onKeyDown={(e) => e.key === 'Enter' && setSelectedId('REACTION_WHEELS')}
          >
            <rect
              x="324"
              y="98"
              width="70"
              height="76"
              rx="6"
              fill={wheelP.fill}
              stroke={selectedId === 'REACTION_WHEELS' ? '#38bdf8' : wheelP.stroke}
              strokeWidth={selectedId === 'REACTION_WHEELS' ? 2.5 : 1.8}
              className={byId.REACTION_WHEELS.state === 'CRITICAL' ? 'animate-pulse' : ''}
            />
            <circle cx="359" cy="124" r="13" fill="none" stroke={wheelP.stroke} strokeWidth="2" />
            <circle cx="359" cy="124" r="4" fill={wheelP.stroke} />
            <text x="359" y="150" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontFamily="IBM Plex Mono">
              ADCS RW
            </text>
            <text x="359" y="164" textAnchor="middle" fill={wheelP.stroke} fontSize="9" fontFamily="IBM Plex Mono">
              {byId.REACTION_WHEELS.headline_metric}
            </text>
          </g>

          {/* Communication Antenna Dish (Top) */}
          <g
            onClick={() => setSelectedId('COMMS_ANTENNA')}
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label={`Inspect Communication Antenna (${commsP.label})`}
            onKeyDown={(e) => e.key === 'Enter' && setSelectedId('COMMS_ANTENNA')}
          >
            <line x1="320" y1="54" x2="320" y2="84" stroke="#64748b" strokeWidth="2.5" />
            <path
              d="M 284 44 Q 320 68 356 44 L 348 34 Q 320 50 292 34 Z"
              fill={commsP.fill}
              stroke={selectedId === 'COMMS_ANTENNA' ? '#38bdf8' : commsP.stroke}
              strokeWidth={selectedId === 'COMMS_ANTENNA' ? 2.5 : 1.8}
              className={byId.COMMS_ANTENNA.state === 'CRITICAL' ? 'animate-pulse' : ''}
            />
            <circle cx="320" cy="28" r="3.5" fill={commsP.stroke} />
            <path
              d="M 307 19 Q 320 9 333 19"
              fill="none"
              stroke={commsP.stroke}
              strokeWidth="1.5"
              strokeOpacity="0.8"
            />
            <text x="380" y="34" fill="#cbd5e1" fontSize="10" fontFamily="IBM Plex Mono">
              RF Antenna ({byId.COMMS_ANTENNA.headline_metric})
            </text>
          </g>

          {/* Bottom label */}
          <text x="320" y="218" textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="IBM Plex Mono">
            Payload / Bus Health: {satellite.health_score.toFixed(1)}% · Active Fault: {satellite.active_fault}
          </text>
        </svg>
      </div>

      {/* Quick Subsystem Selector Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {subsystems.map((sub) => {
          const p = STATE_PALETTE[sub.state];
          const Icon = SUBSYSTEM_ICON[sub.id];
          const selected = sub.id === selectedId;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setSelectedId(sub.id)}
              className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#101826] border-cyan-500/70'
                  : 'bg-[#080C14] border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <Icon className={`w-3.5 h-3.5 shrink-0 ${p.text}`} />
                <span className={`text-[10px] font-mono font-medium ${p.text}`}>{p.label}</span>
              </div>
              <p className="text-xs font-medium text-slate-200 mt-1.5 truncate">{sub.label.split(' ')[0]}</p>
              <p className="text-[11px] font-mono text-slate-400 tabular-nums">{sub.headline_metric}</p>
            </button>
          );
        })}
      </div>

      {/* Focused Subsystem Mini-Panel */}
      <div className="p-4 bg-[#080C14] border border-slate-800 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ActiveIcon className={`w-4 h-4 ${activeColors.text}`} />
            <h4 className="text-xs font-semibold text-white">{active.label}</h4>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono border rounded ${activeColors.badge}`}>
              {active.state === 'CRITICAL' ? (
                <XCircle className="w-3 h-3" />
              ) : active.state === 'DEGRADING' ? (
                <AlertTriangle className="w-3 h-3" />
              ) : (
                <CheckCircle2 className="w-3 h-3" />
              )}
              {activeColors.label.toUpperCase()}
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Nominal: {active.nominal_range}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{active.summary}</p>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80 text-xs font-mono tabular-nums">
          {active.details.map((d) => (
            <div key={d.label}>
              <dt className="text-[10px] text-slate-500">{d.label}</dt>
              <dd className="text-slate-200 mt-0.5">{d.value}</dd>
            </div>
          ))}
        </dl>

        {relatedLogs.length > 0 && (
          <div className="pt-2 border-t border-slate-800/80 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Recent {active.subsystem} Logs
            </p>
            {relatedLogs.map((l) => (
              <div key={l.id} className="text-[11px] font-mono text-slate-300 flex gap-2">
                <span className="text-slate-500 shrink-0 tabular-nums">{l.timestamp.slice(11, 19)}</span>
                <span
                  className={
                    l.severity === 'CRITICAL'
                      ? 'text-rose-400 shrink-0'
                      : l.severity === 'WARN'
                        ? 'text-amber-400 shrink-0'
                        : 'text-slate-400 shrink-0'
                  }
                >
                  [{l.severity}]
                </span>
                <span className="truncate">{l.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
