import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Cpu,
  ExternalLink,
  Play,
  PlusCircle,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  MATCH_FORMATS,
  type DeliveryInput,
  type MatchFormat,
  type PublicUser,
  type SecurityAuditLogDto,
} from '@krikbuzz/shared';
import { api } from '../lib/api';
import type { AdminStatusDto, MatchSummary, ModerationLogRow } from '../lib/types';

interface AdminDashboardProps {
  token: string | null;
  user: PublicUser | null;
  onNavigate: (path: string) => void;
}

const TEAM_OPTIONS = [
  { id: 'ind', name: 'India (IND)' },
  { id: 'aus', name: 'Australia (AUS)' },
  { id: 'eng', name: 'England (ENG)' },
  { id: 'sa', name: 'South Africa (SA)' },
];

const SIMULATE_PRESETS: Array<{
  label: string;
  payload: DeliveryInput | Record<string, never>;
}> = [
  { label: 'Random', payload: {} },
  { label: 'Dot (0)', payload: { runs: 0 } },
  { label: 'Single (1)', payload: { runs: 1 } },
  { label: 'Four (4)', payload: { runs: 4 } },
  { label: 'Six (6)', payload: { runs: 6 } },
  { label: 'Wide (+1)', payload: { extraType: 'wide', runs: 0 } },
  { label: 'No-Ball (+1)', payload: { extraType: 'no_ball', runs: 0 } },
  { label: 'Wicket (Bowled)', payload: { isWicket: true, wicketType: 'bowled', runs: 0 } },
  { label: 'Wicket (Caught)', payload: { isWicket: true, wicketType: 'caught', runs: 0 } },
];

export function AdminDashboard({ token, user, onNavigate }: AdminDashboardProps) {
  const [status, setStatus] = useState<AdminStatusDto | null>(null);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [moderation, setModeration] = useState<ModerationLogRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [simMatchId, setSimMatchId] = useState('demo');
  const [simResult, setSimResult] = useState<string | null>(null);
  const [simBusy, setSimBusy] = useState(false);

  const [newId, setNewId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newFormat, setNewFormat] = useState<MatchFormat>('T20');
  const [newCustomOvers, setNewCustomOvers] = useState(8);
  const [teamAId, setTeamAId] = useState('ind');
  const [teamBId, setTeamBId] = useState('aus');
  const [createResult, setCreateResult] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!token || user?.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const [statusRes, matchesRes, modRes, auditRes] = await Promise.all([
        api.getAdminStatus(token),
        api.listMatches(),
        api.getAdminModeration(token),
        api.getAdminAuditLogs(token),
      ]);
      setStatus(statusRes);
      setMatches(matchesRes.matches);
      setModeration(modRes.records);
      setAuditLogs(auditRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch admin status');
    } finally {
      setLoading(false);
    }
  }, [token, user?.role]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  if (!token || !user || user.role !== 'admin') {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div className="rounded-2xl border border-rose-500/40 bg-white p-6 text-center shadow-sm dark:bg-[#182233]/95">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" aria-hidden="true" />
          <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">
            Admin Access Required
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            This dashboard is restricted to server-verified admin accounts.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Back to Matches
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="min-h-[42px] rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
              >
                Log in
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const triggerSimulate = async (label: string, payload: DeliveryInput | Record<string, never>) => {
    setSimBusy(true);
    setSimResult(null);
    setError(null);
    try {
      const res = await api.simulateBall(simMatchId, payload, token);
      setSimResult(
        `${label}: seq #${res.ball.seq} • ${res.ball.overs} ov • ${res.ball.score}/${res.ball.wickets}`,
      );
      void loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setSimBusy(false);
    }
  };

  const handleCreateMatch = async (event: FormEvent) => {
    event.preventDefault();
    setCreateBusy(true);
    setCreateResult(null);
    setError(null);

    try {
      const res = await api.createAdminMatch(
        {
          id: newId.trim().toLowerCase(),
          title: newTitle.trim(),
          format: newFormat,
          oversPerInnings: newFormat === 'CUSTOM' ? newCustomOvers : undefined,
          teamAId,
          teamBId,
        },
        token,
      );
      setCreateResult(`Created ${res.match.title} (${res.match.id})`);
      setSimMatchId(res.match.id);
      setNewId('');
      setNewTitle('');
      void loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create match');
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900 dark:text-white">
            <ShieldCheck className="h-6 w-6 text-amber-500" aria-hidden="true" />
            Admin Control Centre
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Simulate deliveries, configure multi-format matches, inspect AI quotas, moderation, and
            security audit trails.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAdminData()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {status && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <p className="text-xs text-slate-500 dark:text-slate-400">Active AI Provider</p>
            <p className="mt-1 flex items-center gap-2 text-lg font-extrabold uppercase text-slate-900 dark:text-white">
              <Cpu className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              {status.aiProvider}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              UTC Day: {status.aiQuota.dateUtc}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <p className="text-xs text-slate-500 dark:text-slate-400">WebSocket Clients</p>
            <p className="tabular-nums mt-1 flex items-center gap-2 text-lg font-extrabold text-slate-900 dark:text-white">
              <Activity className="h-4 w-4 text-sky-500" aria-hidden="true" />
              {status.wsConnectedClients}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Demo Format: {status.demoOversPerInnings} ov/inn
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <p className="text-xs text-slate-500 dark:text-slate-400">Commentary Budget</p>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
              {status.aiQuota.commentary.used} / {status.aiQuota.commentary.limit}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Summaries: {status.aiQuota.summary.used} / {status.aiQuota.summary.limit}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <p className="text-xs text-slate-500 dark:text-slate-400">Interactive Ask/Mod Budget</p>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
              {status.aiQuota.interactive.used} / {status.aiQuota.interactive.limit}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Daily quota guard active
            </p>
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <Play className="h-4 w-4 text-emerald-500" aria-hidden="true" />
            Manual Ball Simulator
          </h2>

          <div>
            <label
              htmlFor="sim-match-select"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300"
            >
              Target Match
            </label>
            <select
              id="sim-match-select"
              value={simMatchId}
              onChange={(e) => setSimMatchId(e.target.value)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.id} • {m.format})
                </option>
              ))}
              {!matches.some((m) => m.id === 'demo') && <option value="demo">demo</option>}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {SIMULATE_PRESETS.map((btn) => (
              <button
                key={btn.label}
                type="button"
                disabled={simBusy}
                onClick={() => void triggerSimulate(btn.label, btn.payload)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800 transition hover:border-emerald-500/60 hover:bg-emerald-50/40 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {btn.label}
              </button>
            ))}
          </div>

          {simResult && (
            <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              {simResult}
            </p>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <PlusCircle className="h-4 w-4 text-sky-500" aria-hidden="true" />
            Create Multi-Format Match
          </h2>

          <form onSubmit={(e) => void handleCreateMatch(e)} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="new-match-id"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Match Slug ID
                </label>
                <input
                  id="new-match-id"
                  type="text"
                  required
                  value={newId}
                  onChange={(e) => setNewId(e.target.value)}
                  placeholder="ind-aus-t20"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="new-match-format"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Format
                </label>
                <select
                  id="new-match-format"
                  value={newFormat}
                  onChange={(e) => setNewFormat(e.target.value as MatchFormat)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {MATCH_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="new-match-title"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Match Title
              </label>
              <input
                id="new-match-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="India vs Australia • 1st T20I"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {newFormat === 'CUSTOM' && (
              <div>
                <label
                  htmlFor="custom-overs-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Custom Overs Per Innings (1–50)
                </label>
                <input
                  id="custom-overs-input"
                  type="number"
                  min={1}
                  max={50}
                  value={newCustomOvers}
                  onChange={(e) => setNewCustomOvers(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="team-a-select"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Team A (Bats First)
                </label>
                <select
                  id="team-a-select"
                  value={teamAId}
                  onChange={(e) => setTeamAId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {TEAM_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="team-b-select"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Team B
                </label>
                <select
                  id="team-b-select"
                  value={teamBId}
                  onChange={(e) => setTeamBId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {TEAM_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={createBusy}
              className="min-h-[42px] w-full rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950"
            >
              {createBusy ? 'Creating Match...' : 'Create Match'}
            </button>
          </form>

          {createResult && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              <span>{createResult}</span>
              <button
                type="button"
                onClick={() => onNavigate(`/match/${encodeURIComponent(simMatchId)}`)}
                className="inline-flex items-center gap-1 font-bold underline"
              >
                Open <ExternalLink className="h-3 w-3" />
              </button>
            </div>
          )}
        </section>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-700/55">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Security Audit Events
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-700/55 dark:bg-[#121b28] dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Event</th>
                <th className="px-4 py-2.5">IP Address</th>
                <th className="px-4 py-2.5">Details</th>
                <th className="px-4 py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-5 text-center text-slate-400">
                    No security audit events recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.slice(0, 20).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {log.eventType}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-slate-500 dark:text-slate-400">
                      {log.ipAddress ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {log.metadataJson ? JSON.stringify(log.metadataJson) : '—'}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-slate-500 dark:text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-700/55">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            Recent Moderation Audit Records
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-700/55 dark:bg-[#121b28] dark:text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Match
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Decision
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Detector
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Reason
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Time
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {moderation.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-5 text-center text-slate-400">
                    No moderation records logged yet.
                  </td>
                </tr>
              ) : (
                moderation.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                      {rec.matchId}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          rec.decision === 'blocked'
                            ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {rec.decision}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {rec.detector}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">{rec.reason}</td>
                    <td className="tabular-nums px-4 py-2.5 text-slate-500 dark:text-slate-400">
                      {new Date(rec.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
