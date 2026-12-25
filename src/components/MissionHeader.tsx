import { LogOut, Radio } from 'lucide-react';
import type { OperatorProfile } from '../types/orbital.ts';

export type NavTab = 'overview' | 'incidents' | 'fleet' | 'operators';

interface MissionHeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  profile: OperatorProfile;
  isFlightDirector: boolean;
  onLogout: () => void;
}

export function MissionHeader({
  activeTab,
  onSelectTab,
  profile,
  isFlightDirector,
  onLogout,
}: MissionHeaderProps) {
  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'incidents', label: 'Incidents' },
    { id: 'fleet', label: 'Fleet' },
  ];
  if (isFlightDirector) {
    navItems.push({ id: 'operators', label: 'Operators' });
  }

  return (
    <header className="sticky top-0 z-40 h-14 bg-[#07090E]/95 backdrop-blur border-b border-slate-800/90">
      <div className="max-w-[1480px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        {/* Brand + persistent SIMULATED TELEMETRY badge */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('overview')}
            className="inline-flex items-center gap-2 font-display text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer hover:text-cyan-300 transition-colors"
          >
            <img
              src="/app-icon.png"
              alt="SATGuard AI icon"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-md object-cover shrink-0 border border-slate-700/70"
            />
            <span>SATGuard AI</span>
          </button>
          <span
            className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-mono font-semibold tracking-wider uppercase rounded border border-amber-500/50 bg-amber-950/50 text-amber-300 whitespace-nowrap"
            title="All orbital readings and faults in this console are simulated"
          >
            <Radio className="w-3 h-3 shrink-0" />
            SIMULATED TELEMETRY
          </span>
        </div>

        {/* Navigation links */}
        <nav className="flex items-center gap-5 sm:gap-6 overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative h-14 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-cyan-400" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Operator identity & Sign Out */}
        <div className="flex items-center gap-4 shrink-0">
          <div className="hidden md:flex items-center gap-2 text-xs whitespace-nowrap">
            <span className="text-slate-200 font-medium max-w-[140px] truncate">
              {profile.full_name}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className={isFlightDirector ? 'text-cyan-400 font-medium' : 'text-slate-400'}>
              {isFlightDirector ? 'Flight Director' : 'Telemetry Analyst'}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0D121C] border border-slate-700/80 rounded-md hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
