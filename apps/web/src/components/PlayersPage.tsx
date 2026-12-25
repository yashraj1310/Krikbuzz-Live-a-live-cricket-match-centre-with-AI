import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, GitCompareArrows, Search, ShieldCheck, Trophy, Users } from 'lucide-react';
import {
  MATCH_FORMATS,
  PLAYER_ROLES,
  type MatchFormat,
  type PlayerListItemDto,
  type PlayerRole,
} from '@krikbuzz/shared';
import { api } from '../lib/api';
import { PlayerVisual } from './PlayerVisual';

interface PlayersPageProps {
  onOpenPlayer: (playerId: string) => void;
  onComparePlayers: (ids: string[]) => void;
}

const TEAMS = [
  { id: '', label: 'All Teams' },
  { id: 'ind', label: 'India (IND)' },
  { id: 'aus', label: 'Australia (AUS)' },
  { id: 'eng', label: 'England (ENG)' },
  { id: 'sa', label: 'South Africa (SA)' },
];

export function PlayersPage({ onOpenPlayer, onComparePlayers }: PlayersPageProps) {
  const [q, setQ] = useState('');
  const [teamId, setTeamId] = useState('');
  const [role, setRole] = useState<PlayerRole | ''>('');
  const [format, setFormat] = useState<MatchFormat | ''>('');
  const [sort, setSort] = useState<'runs' | 'wickets' | 'strike_rate' | 'economy' | 'name'>('runs');
  const [players, setPlayers] = useState<PlayerListItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const reqSeqRef = useRef(0);

  const loadPlayers = useCallback(async () => {
    const reqId = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchPlayers({
        q: q.trim() || undefined,
        teamId: teamId || undefined,
        role: role || undefined,
        format: format || undefined,
        sort,
        limit: 48,
      });
      if (reqId !== reqSeqRef.current) return;
      setPlayers(res.players);
      setTotal(res.total);
    } catch (err) {
      if (reqId !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load players');
    } finally {
      if (reqId === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [q, teamId, role, format, sort]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPlayers();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadPlayers]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-8">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Squad Discovery &amp; Analytics
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Cricket Players Directory
            </h1>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
              Search squad players by team, role, or match format. Every stat shown is calculated
              live from recorded match deliveries.
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {total} Verified Profiles
          </span>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search
              className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search Kohli, Starc, IND..."
              aria-label="Search players by name, country, or team"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700/70 dark:bg-[#121b28] dark:text-white"
            />
          </div>

          <select
            aria-label="Filter by role"
            value={role}
            onChange={(e) => setRole(e.target.value as PlayerRole | '')}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700/70 dark:bg-[#121b28] dark:text-white"
          >
            <option value="">All Roles</option>
            {PLAYER_ROLES.map((r) => (
              <option key={r} value={r}>
                {r.charAt(0).toUpperCase() + r.slice(1)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter stats by match format"
            value={format}
            onChange={(e) => setFormat(e.target.value as MatchFormat | '')}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700/70 dark:bg-[#121b28] dark:text-white"
          >
            <option value="">All Formats</option>
            {MATCH_FORMATS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort players"
            value={sort}
            onChange={(e) =>
              setSort(e.target.value as 'runs' | 'wickets' | 'strike_rate' | 'economy' | 'name')
            }
            className="min-h-[42px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700/70 dark:bg-[#121b28] dark:text-white"
          >
            <option value="runs">Sort: Most Runs</option>
            <option value="wickets">Sort: Most Wickets</option>
            <option value="strike_rate">Sort: Strike Rate</option>
            <option value="economy">Sort: Economy</option>
            <option value="name">Sort: Name (A–Z)</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {TEAMS.map((t) => (
            <button
              key={t.id || 'all'}
              type="button"
              onClick={() => setTeamId(t.id)}
              className={`min-h-[34px] rounded-full px-3.5 py-1 text-xs font-bold transition ${
                teamId === t.id
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {loading && players.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="h-44 rounded-2xl border border-slate-200 bg-white dark:border-slate-700/60 dark:bg-[#182233]"
            />
          ))}
        </div>
      ) : players.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:text-slate-400">
          No players matched your filters. Try clearing search or team filters.
        </div>
      ) : (
        <div
          className={`grid gap-4 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-3 ${
            loading ? 'opacity-70' : 'opacity-100'
          }`}
        >
          {players.map((p) => {
            const isSelected = selectedIds.includes(p.id);
            return (
              <article
                key={p.id}
                className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-500/60 hover:shadow-md dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <PlayerVisual
                        name={p.name}
                        teamShortName={p.teamShortName}
                        teamColorHex={p.teamColorHex}
                        role={p.role}
                        jerseyNumber={p.jerseyNumber}
                        battingOrder={p.battingOrder}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                          {p.country} • {p.role}
                        </p>
                        <button
                          type="button"
                          onClick={() => onOpenPlayer(p.id)}
                          className="truncate text-left text-base font-extrabold text-slate-900 group-hover:text-emerald-700 dark:text-white dark:group-hover:text-emerald-400"
                        >
                          {p.name}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleSelect(p.id)}
                      aria-pressed={isSelected}
                      aria-label={`Select ${p.name} for comparison`}
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-bold transition ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-500 text-white dark:text-slate-950'
                          : 'border-slate-300 bg-slate-50 text-slate-500 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                      }`}
                    >
                      {isSelected ? <Check className="h-3.5 w-3.5" /> : '+'}
                    </button>
                  </div>

                  <p className="mt-2.5 truncate text-xs text-slate-600 dark:text-slate-400">
                    {p.battingStyle ?? 'Batter'} • {p.bowlingStyle ?? 'Squad player'}
                  </p>
                </div>

                {p.role === 'bowler' ? (
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Wkts</span>
                      <span className="tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                        {p.totalWickets}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Econ</span>
                      <span className="tabular-nums font-bold text-slate-700 dark:text-slate-200">
                        {p.economy > 0 ? p.economy.toFixed(2) : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Matches</span>
                      <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                        {p.matchesPlayed}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Runs</span>
                      <span className="tabular-nums font-extrabold text-slate-900 dark:text-white">
                        {p.totalRuns}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">SR</span>
                      <span className="tabular-nums font-bold text-slate-700 dark:text-slate-200">
                        {p.strikeRate.toFixed(1)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Wkts</span>
                      <span className="tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                        {p.totalWickets}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onOpenPlayer(p.id)}
                  className="mt-3 inline-flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-emerald-500/15 hover:text-emerald-800 dark:bg-[#121b28] dark:text-slate-300 dark:hover:text-emerald-300"
                >
                  <span>Full Profile &amp; Charts</span>
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      )}

      {selectedIds.length > 0 && (
        <div className="sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-white/95 px-5 py-3 shadow-2xl backdrop-blur dark:bg-[#182233]/95">
          <p className="text-xs font-bold text-slate-800 sm:text-sm dark:text-slate-100">
            {selectedIds.length} player{selectedIds.length === 1 ? '' : 's'} selected (choose 2–4 to
            compare)
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={selectedIds.length < 2}
              onClick={() => onComparePlayers(selectedIds)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950"
            >
              <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
              Compare Now
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
