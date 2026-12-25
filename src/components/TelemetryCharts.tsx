import { Download } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { telemetryHistoryToCsv } from '../lib/predictiveEngine.ts';
import { getSatelliteProfile, type SatelliteState, type TelemetryPoint } from '../types/orbital.ts';

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{
    name: string;
    value: number;
    color: string;
    dataKey: string;
  }>;
  label?: string;
}

function TelemetryTooltip({ active, payload, label }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-[#0B0F18] border border-slate-700 rounded-md px-3 py-2 text-xs font-mono">
      <p className="text-slate-400 mb-1">{label} · SIMULATED</p>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex items-center justify-between gap-4 tabular-nums">
          <span style={{ color: entry.color }}>{entry.name}</span>
          <span className="text-white font-medium">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

function formatTick(iso: string): string {
  return iso.slice(11, 19);
}

function getDeltaTone(isFault: boolean): string {
  return isFault ? 'text-rose-400' : 'text-emerald-400';
}

export function TelemetryCharts({ satellite }: { satellite: SatelliteState }) {
  const profile = getSatelliteProfile(satellite.id);
  const data = satellite.history.map((pt: TelemetryPoint) => ({
    time: formatTick(pt.timestamp),
    battery_voltage: pt.battery_voltage,
    solar_array_temp: pt.solar_array_temp,
    wheel_vibration_g: pt.wheel_vibration_g,
    link_margin_db: pt.link_margin_db,
    payload_power_kw: pt.payload_power_kw,
  }));

  const latest = satellite.latest;
  const batteryFault =
    latest.battery_voltage < profile.battery_v_min || latest.battery_voltage > profile.battery_v_max;
  const tempFault =
    latest.solar_array_temp > profile.solar_temp_max_c ||
    latest.solar_array_temp < profile.solar_temp_min_c;
  const vibFault = latest.wheel_vibration_g >= profile.wheel_vib_max_g;
  const commsFault =
    profile.link_metric_unit === 'dB'
      ? latest.link_margin_db < profile.link_metric_min
      : latest.payload_power_kw > profile.link_metric_max;

  const handleExportCsv = () => {
    const csv = telemetryHistoryToCsv(satellite);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `SIMULATED_SATGuard_${satellite.id}_telemetry.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Power & Thermal Subsystem */}
      <section className="lg:col-span-12 bg-[#0D121C] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-sm font-semibold text-white">
                Power &amp; Thermal Subsystem
              </h3>
              <span className="text-[10px] font-mono text-amber-300/90 border border-amber-500/40 bg-amber-950/40 px-1.5 py-0.5 rounded">
                SIMULATED TELEMETRY
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Battery bus (nominal {profile.battery_v_min.toFixed(1)}–{profile.battery_v_max.toFixed(1)} V) · Solar array temp ({profile.solar_temp_min_c}°C to +{profile.solar_temp_max_c}°C)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-mono text-xs tabular-nums">
            <div>
              <span className="text-slate-400 mr-2">Bus Voltage</span>
              <span className={`font-semibold text-sm ${getDeltaTone(batteryFault)}`}>
                {latest.battery_voltage.toFixed(2)} V
              </span>
            </div>
            <div>
              <span className="text-slate-400 mr-2">Solar Temp</span>
              <span className={`font-semibold text-sm ${getDeltaTone(tempFault)}`}>
                {latest.solar_array_temp.toFixed(1)} °C
              </span>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] bg-[#080C14] border border-slate-700 rounded text-slate-200 hover:border-cyan-500/60 transition-colors cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="h-[230px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#1B2433" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={{ stroke: '#1B2433' }}
                tickLine={false}
                minTickGap={34}
              />
              <YAxis
                yAxisId="volt"
                domain={[Math.floor(profile.battery_v_min - 7), Math.ceil(profile.battery_v_max + 2)]}
                tick={{ fill: '#06B6D4', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                unit="V"
              />
              <YAxis
                yAxisId="temp"
                orientation="right"
                domain={[Math.min(-60, profile.solar_temp_min_c - 10), profile.solar_temp_max_c + 65]}
                tick={{ fill: '#F59E0B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                unit="°C"
              />
              <Tooltip content={<TelemetryTooltip />} />
              <ReferenceLine yAxisId="volt" y={profile.battery_v_min} stroke="#F43F5E" strokeDasharray="4 4" strokeOpacity={0.75} />
              <ReferenceLine yAxisId="temp" y={profile.solar_temp_max_c} stroke="#F43F5E" strokeDasharray="4 4" strokeOpacity={0.5} />
              <Line
                yAxisId="volt"
                type="monotone"
                dataKey="battery_voltage"
                name="Battery (V)"
                stroke={batteryFault ? '#F43F5E' : '#06B6D4'}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                yAxisId="temp"
                type="monotone"
                dataKey="solar_array_temp"
                name="Solar Temp (°C)"
                stroke="#F59E0B"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* ADCS Reaction Wheel Vibration */}
      <section className="lg:col-span-6 bg-[#0D121C] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              ADCS Wheel Vibration
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Simulated · Limit &lt; {profile.wheel_vib_max_g.toFixed(2)} g ({latest.reaction_wheel_rpm.toLocaleString()} RPM)
            </p>
          </div>
          <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
            <span className={`font-semibold text-sm ${getDeltaTone(vibFault)}`}>
              {latest.wheel_vibration_g.toFixed(3)} g
            </span>
            <span className={vibFault ? 'text-rose-400 font-medium' : 'text-emerald-400 font-medium'}>
              {vibFault ? '✖ Alert' : '● Stable'}
            </span>
          </div>
        </div>

        <div className="h-[205px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
              <CartesianGrid stroke="#1B2433" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={{ stroke: '#1B2433' }}
                tickLine={false}
                minTickGap={42}
              />
              <YAxis
                domain={[0, Math.max(0.45, profile.wheel_vib_max_g * 2.5)]}
                tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                unit="g"
              />
              <Tooltip content={<TelemetryTooltip />} />
              <ReferenceLine y={profile.wheel_vib_max_g} stroke="#F43F5E" strokeDasharray="4 4" strokeOpacity={0.75} />
              <Line
                type="monotone"
                dataKey="wheel_vibration_g"
                name="Vibration (g)"
                stroke={vibFault ? '#F43F5E' : '#10B981'}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Comms Link Margin / SAR Payload Power */}
      <section className="lg:col-span-6 bg-[#0D121C] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              {profile.link_metric_label}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Simulated · Nominal {profile.link_metric_min}–{profile.link_metric_max} {profile.link_metric_unit}
            </p>
          </div>
          <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
            <span className={`font-semibold text-sm ${getDeltaTone(commsFault)}`}>
              {profile.link_metric_unit === 'dB'
                ? `${latest.link_margin_db.toFixed(1)} dB`
                : `${latest.payload_power_kw.toFixed(2)} kW`}
            </span>
            <span className={commsFault ? 'text-rose-400 font-medium' : 'text-emerald-400 font-medium'}>
              {commsFault ? '✖ Alert' : '● Nominal'}
            </span>
          </div>
        </div>

        <div className="h-[205px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <CartesianGrid stroke="#1B2433" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={{ stroke: '#1B2433' }}
                tickLine={false}
                minTickGap={42}
              />
              <YAxis
                domain={profile.link_metric_unit === 'dB' ? [0, 32] : [0.5, 2.5]}
                tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<TelemetryTooltip />} />
              <ReferenceLine
                y={profile.link_metric_unit === 'dB' ? profile.link_metric_min : profile.link_metric_max}
                stroke="#F43F5E"
                strokeDasharray="4 4"
                strokeOpacity={0.75}
              />
              <Line
                type="monotone"
                dataKey={profile.link_metric_unit === 'dB' ? 'link_margin_db' : 'payload_power_kw'}
                name={profile.link_metric_label}
                stroke={commsFault ? '#F43F5E' : '#38BDF8'}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
