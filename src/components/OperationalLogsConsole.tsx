import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { LogSeverity, OperationalLogEntry, SubsystemType } from '../types/orbital.ts';

interface OperationalLogsConsoleProps {
  logs: OperationalLogEntry[];
  selectedSatelliteId: string;
}

const SEVERITIES: Array<'ALL' | LogSeverity> = ['ALL', 'INFO', 'WARN', 'CRITICAL'];
const SUBSYSTEMS: Array<'ALL' | SubsystemType> = ['ALL', 'POWER', 'ADCS', 'COMMS', 'THERMAL', 'PAYLOAD', 'PROPULSION', 'SYSTEM'];

const SUBSYSTEM_COLOR: Record<SubsystemType, string> = {
  POWER: 'text-cyan-400',
  ADCS: 'text-emerald-400',
  COMMS: 'text-sky-400',
  THERMAL: 'text-amber-400',
  PAYLOAD: 'text-violet-300',
  PROPULSION: 'text-indigo-300',
  SYSTEM: 'text-slate-300',
};

const SEVERITY_COLOR: Record<LogSeverity, string> = {
  INFO: 'text-slate-400',
  WARN: 'text-amber-400',
  CRITICAL: 'text-rose-400 font-semibold',
};

export function OperationalLogsConsole({ logs, selectedSatelliteId }: OperationalLogsConsoleProps) {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | LogSeverity>('ALL');
  const [subsystemFilter, setSubsystemFilter] = useState<'ALL' | SubsystemType>('ALL');
  const [scopeSelectedOnly, setScopeSelectedOnly] = useState(false);
  const [search, setSearch] = useState('');

  const filteredLogs = useMemo(() => {
    const query = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (scopeSelectedOnly && entry.satellite_id !== selectedSatelliteId) return false;
      if (severityFilter !== 'ALL' && entry.severity !== severityFilter) return false;
      if (subsystemFilter !== 'ALL' && entry.subsystem !== subsystemFilter) return false;
      if (
        query &&
        !entry.message.toLowerCase().includes(query) &&
        !entry.satellite_id.toLowerCase().includes(query) &&
        !entry.subsystem.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, scopeSelectedOnly, selectedSatelliteId, severityFilter, subsystemFilter, search]);

  return (
    <section className="bg-[#0D121C] border border-slate-800 rounded-lg p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">Operational Logs Console</h3>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            Showing {filteredLogs.length} of {logs.length} subsystem events
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#080C14] border border-slate-800 rounded-md">
          {SEVERITIES.map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                severityFilter === sev
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {sev === 'ALL' ? 'All' : sev}
            </button>
          ))}
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event message, satellite, or subsystem..."
            className="w-full pl-9 pr-3 py-2 bg-[#080C14] border border-slate-800 rounded-md text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>

        <select
          aria-label="Filter by subsystem"
          value={subsystemFilter}
          onChange={(e) => setSubsystemFilter(e.target.value as 'ALL' | SubsystemType)}
          className="px-3 py-2 bg-[#080C14] border border-slate-800 rounded-md text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
        >
          {SUBSYSTEMS.map((sub) => (
            <option key={sub} value={sub}>
              {sub === 'ALL' ? 'All Subsystems' : sub}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setScopeSelectedOnly((prev) => !prev)}
          className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
            scopeSelectedOnly
              ? 'bg-cyan-950/50 border-cyan-500/50 text-cyan-200'
              : 'bg-[#080C14] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          {scopeSelectedOnly ? `${selectedSatelliteId} Only` : 'Entire Fleet'}
        </button>
      </div>

      {/* Terminal viewport */}
      <div className="bg-[#06090F] border border-slate-800/90 rounded-md h-[290px] overflow-y-auto font-mono text-xs divide-y divide-slate-800/50">
        {filteredLogs.length === 0 ? (
          <div className="h-full flex items-center justify-center text-slate-500 text-xs">
            No operational events match the current filters.
          </div>
        ) : (
          filteredLogs.map((entry) => (
            <div
              key={entry.id}
              className="px-3.5 py-2 flex items-start gap-3 hover:bg-slate-900/40 transition-colors"
            >
              <span className="text-slate-500 shrink-0 tabular-nums">
                {entry.timestamp.slice(11, 19)}
              </span>
              <span className="text-slate-300 shrink-0 w-[108px] truncate">
                {entry.satellite_id}
              </span>
              <span className={`shrink-0 w-[72px] ${SEVERITY_COLOR[entry.severity]}`}>
                {entry.severity}
              </span>
              <span className={`shrink-0 w-[86px] ${SUBSYSTEM_COLOR[entry.subsystem]}`}>
                {entry.subsystem}
              </span>
              <span className="text-slate-200 break-words leading-relaxed flex-1">
                {entry.message}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
