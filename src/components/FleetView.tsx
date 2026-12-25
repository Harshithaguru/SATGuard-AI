import { ArrowUpRight, Moon, Sun } from 'lucide-react';
import { getSatelliteProfile, type SatelliteState } from '../types/orbital.ts';

const SAT_IMAGES: Record<string, string> = {
  'SAT-ALPHA-01': '/src/assets/images/sat_alpha_render_1798183540209.jpg',
  'SAT-BETA-04': '/src/assets/images/sat_beta_render_1798183539494.jpg',
  'SAT-GAMMA-07': '/src/assets/images/sat_gamma_render_1798183539607.jpg',
};

interface FleetViewProps {
  satellites: SatelliteState[];
  selectedSatelliteId: string;
  onMonitorSatellite: (id: string) => void;
}

export function FleetView({
  satellites,
  selectedSatelliteId,
  onMonitorSatellite,
}: FleetViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
            Satellite Fleet Registry
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Orbital parameters, realistic nominal operating envelopes, and subsystem readiness across simulated assets.
          </p>
        </div>
        <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-300">
          SIMULATED TELEMETRY
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {satellites.map((sat) => {
          const isCritical = sat.status === 'CRITICAL';
          const isRecovering = sat.status === 'RECOVERING';
          const isSelected = sat.id === selectedSatelliteId;
          const imgSrc = SAT_IMAGES[sat.id];
          const profile = getSatelliteProfile(sat.id);
          const isEclipse = (sat.orbital_phase ?? sat.latest.orbital_phase) === 'ECLIPSE';

          return (
            <article
              key={sat.id}
              className={`bg-[#0D121C] border rounded-lg overflow-hidden flex flex-col ${
                isCritical
                  ? 'border-rose-500/60'
                  : isSelected
                    ? 'border-cyan-500/50'
                    : 'border-slate-800'
              }`}
            >
              <div className="aspect-[16/9] bg-[#07090E] relative overflow-hidden border-b border-slate-800">
                {imgSrc && (
                  <img
                    src={imgSrc}
                    alt={`${sat.name} orbital technical render`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-cyan-400 font-medium">{sat.id}</span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border ${
                        isEclipse
                          ? 'bg-indigo-950/60 border-indigo-400/50 text-indigo-200'
                          : 'bg-sky-950/50 border-sky-400/40 text-sky-200'
                      }`}
                    >
                      {isEclipse ? <Moon className="w-2.5 h-2.5" /> : <Sun className="w-2.5 h-2.5" />}
                      {isEclipse ? 'Eclipse' : 'Sunlit'}
                    </span>
                    <span
                      className={
                        isCritical
                          ? 'text-rose-400 font-semibold'
                          : isRecovering
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }
                    >
                      {isCritical ? '✖ Critical' : isRecovering ? '▲ Recovering' : '● Nominal'}
                    </span>
                  </div>
                  <h2 className="font-display text-base font-semibold text-white">{sat.name}</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">{sat.mission_role}</p>
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-4 border-t border-slate-800/80 text-xs font-mono tabular-nums">
                  <div>
                    <dt className="text-slate-500">Orbit</dt>
                    <dd className="text-slate-200 mt-0.5">
                      {sat.orbit_type} · ~{sat.altitude_km.toLocaleString()} km
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Health Score</dt>
                    <dd
                      className={`mt-0.5 font-semibold ${
                        sat.health_score < 65
                          ? 'text-rose-400'
                          : sat.health_score < 85
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {sat.health_score.toFixed(1)}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Battery Nominal</dt>
                    <dd className="text-slate-200 mt-0.5">
                      {profile.battery_v_min.toFixed(1)}–{profile.battery_v_max.toFixed(1)} V
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Solar Temp</dt>
                    <dd className="text-slate-200 mt-0.5">
                      {profile.solar_temp_min_c}°C to {profile.solar_temp_max_c}°C
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Wheel Vib Limit</dt>
                    <dd className="text-slate-200 mt-0.5">&lt; {profile.wheel_vib_max_g.toFixed(2)} g</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{profile.link_metric_label}</dt>
                    <dd className="text-slate-200 mt-0.5">
                      {profile.link_metric_min}–{profile.link_metric_max} {profile.link_metric_unit}
                    </dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={() => onMonitorSatellite(sat.id)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium bg-[#080C14] border border-slate-700 text-slate-100 rounded-md hover:border-cyan-500/60 hover:text-cyan-200 transition-colors cursor-pointer"
                >
                  Open Live Telemetry
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
