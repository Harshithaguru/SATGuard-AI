import { useState } from 'react';
import { Loader2, Shield } from 'lucide-react';
import type { OperatorProfile, OperatorRole } from '../types/orbital.ts';

interface OperatorsViewProps {
  operators: OperatorProfile[];
  currentUserId: string;
  loading: boolean;
  onUpdateOperator: (
    targetUid: string,
    updates: { full_name: string; role: OperatorRole; assigned_satellite_id: string }
  ) => Promise<void>;
  onRefresh: () => void;
}

const SAT_IDS = ['SAT-ALPHA-01', 'SAT-BETA-04', 'SAT-GAMMA-07'];

export function OperatorsView({
  operators,
  currentUserId,
  loading,
  onUpdateOperator,
  onRefresh,
}: OperatorsViewProps) {
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleChange = async (
    op: OperatorProfile,
    nextRole: OperatorRole,
    nextSat: string
  ) => {
    setBusyUid(op.id);
    setFeedback(null);
    setError(null);
    try {
      await onUpdateOperator(op.id, {
        full_name: op.full_name,
        role: nextRole,
        assigned_satellite_id: nextSat,
      });
      setFeedback(`Updated access assignment for ${op.full_name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update operator assignment.');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
            Operator Access Management
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Assign Flight Director or Telemetry Analyst permissions and primary satellite coverage.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="px-3 py-2 text-xs font-medium bg-[#0D121C] border border-slate-800 text-slate-300 rounded-md hover:border-slate-600 hover:text-white transition-colors cursor-pointer"
        >
          Refresh Directory
        </button>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-950/40 border border-emerald-500/40 rounded-md text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-950/40 border border-rose-500/40 rounded-md text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400 bg-[#0D121C] border border-slate-800 rounded-lg">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          Loading operator directory...
        </div>
      ) : (
        <div className="bg-[#0D121C] border border-slate-800 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-3 px-4 font-medium">Operator</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Assigned Satellite</th>
                <th className="py-3 px-4 font-medium">Registered</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {operators.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                    No verified operators registered yet.
                  </td>
                </tr>
              ) : (
                operators.map((op) => {
                  const isSelf = op.id === currentUserId;
                  const busy = busyUid === op.id;

                  return (
                    <tr key={op.id} className="hover:bg-slate-900/35">
                      <td className="py-3 px-4 font-medium text-slate-100 whitespace-nowrap">
                        {op.full_name}
                        {isSelf && (
                          <span className="ml-2 text-xs text-cyan-400 font-normal">(You)</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-400 whitespace-nowrap">
                        {op.email}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Shield
                            className={`w-3.5 h-3.5 ${
                              op.role === 'flight_director' ? 'text-cyan-400' : 'text-slate-500'
                            }`}
                          />
                          <select
                            aria-label={`Role for ${op.full_name}`}
                            disabled={busy || isSelf}
                            value={op.role}
                            onChange={(e) =>
                              handleChange(op, e.target.value as OperatorRole, op.assigned_satellite_id)
                            }
                            className="bg-[#080C14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 disabled:opacity-60 focus:outline-none focus:border-cyan-500"
                          >
                            <option value="flight_director">Flight Director</option>
                            <option value="telemetry_analyst">Telemetry Analyst</option>
                          </select>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <select
                          aria-label={`Assigned satellite for ${op.full_name}`}
                          disabled={busy}
                          value={op.assigned_satellite_id}
                          onChange={(e) => handleChange(op, op.role, e.target.value)}
                          className="bg-[#080C14] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 disabled:opacity-60 focus:outline-none focus:border-cyan-500"
                        >
                          {SAT_IDS.map((sid) => (
                            <option key={sid} value={sid}>
                              {sid}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(op.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
