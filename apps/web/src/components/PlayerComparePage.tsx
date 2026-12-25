import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, GitCompareArrows, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  MATCH_FORMATS,
  type MatchFormat,
  type PlayerComparisonDto,
  type PlayerListItemDto,
  type PlayerProfileDto,
} from '@krikbuzz/shared';
import { api } from '../lib/api';
import type { MatchSummary } from '../lib/types';
import { PlayerVisual } from './PlayerVisual';

interface PlayerComparePageProps {
  initialIds: string[];
  onOpenPlayer: (id: string) => void;
}

type CompareScope = 'overall' | 'match';
type MetricFocus = 'smart' | 'batting' | 'bowling' | 'all';

interface ComparisonMetricDef {
  id: string;
  label: string;
  category: 'batting' | 'bowling' | 'general';
  getVal: (p: PlayerProfileDto) => number;
  formatVal: (p: PlayerProfileDto) => string;
  lowerIsBetter?: boolean;
  includeInOverallOnly?: boolean;
}

const COMPARE_COLORS = ['#10b981', '#0ea5e9', '#f59e0b', '#a855f7'];

export function PlayerComparePage({ initialIds, onOpenPlayer }: PlayerComparePageProps) {
  const [directory, setDirectory] = useState<PlayerListItemDto[]>([]);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);
  const [scope, setScope] = useState<CompareScope>('overall');
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [selectedFormat, setSelectedFormat] = useState<MatchFormat | ''>('');
  const [metricFocus, setMetricFocus] = useState<MetricFocus>('smart');
  const [comparison, setComparison] = useState<PlayerComparisonDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const compareReqSeqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.searchPlayers({ limit: 48, sort: 'runs' }),
      api.listMatches().catch(() => ({ matches: [] as MatchSummary[] })),
    ])
      .then(([playerRes, matchRes]) => {
        if (cancelled) return;
        setDirectory(playerRes.players);
        setMatches(matchRes.matches);
        if (matchRes.matches.length > 0 && !matchRes.matches.some((m) => m.id === 'demo')) {
          setSelectedMatchId(matchRes.matches[0]!.id);
        }
        if (initialIds.length < 2 && playerRes.players.length >= 2) {
          setSelectedIds([playerRes.players[0]!.id, playerRes.players[1]!.id]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load player directory');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [initialIds]);

  const runCompare = useCallback(
    async (ids: string[], nextScope: CompareScope, matchId: string, fmt: MatchFormat | '') => {
      const reqId = ++compareReqSeqRef.current;
      const distinct = Array.from(new Set(ids)).filter(Boolean);
      if (distinct.length < 2) {
        setComparison(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await api.comparePlayers(distinct.slice(0, 4), {
          matchId: nextScope === 'match' && matchId ? matchId : undefined,
          format: nextScope === 'overall' && fmt ? fmt : undefined,
        });
        if (reqId !== compareReqSeqRef.current) return;
        setComparison(res);
      } catch (err) {
        if (reqId !== compareReqSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Unable to compare selected players');
      } finally {
        if (reqId === compareReqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (selectedIds.length >= 2) {
      void runCompare(selectedIds, scope, selectedMatchId, selectedFormat);
    }
  }, [selectedIds, scope, selectedMatchId, selectedFormat, runCompare]);

  const setSlot = (index: number, nextId: string) => {
    setSelectedIds((prev) => {
      const copy = [...prev];
      copy[index] = nextId;
      return copy.filter((val, idx) => Boolean(val) && copy.indexOf(val) === idx);
    });
  };

  const compared = useMemo(() => comparison?.players ?? [], [comparison]);

  const allMetrics: ComparisonMetricDef[] = useMemo(
    () => [
      {
        id: 'matches',
        label: 'Matches Recorded',
        category: 'general',
        getVal: (p) => p.matchesPlayed,
        formatVal: (p) => String(p.matchesPlayed),
        includeInOverallOnly: true,
      },
      {
        id: 'runs',
        label: 'Runs Scored',
        category: 'batting',
        getVal: (p) => p.careerTotals.runs,
        formatVal: (p) => String(p.careerTotals.runs),
      },
      {
        id: 'balls',
        label: 'Balls Faced',
        category: 'batting',
        getVal: (p) => p.careerTotals.ballsFaced,
        formatVal: (p) => String(p.careerTotals.ballsFaced),
      },
      {
        id: 'highest',
        label: 'Highest Score',
        category: 'batting',
        getVal: (p) => p.careerTotals.highestScore,
        formatVal: (p) => String(p.careerTotals.highestScore),
        includeInOverallOnly: true,
      },
      {
        id: 'avg',
        label: 'Batting Average',
        category: 'batting',
        getVal: (p) => p.careerTotals.average,
        formatVal: (p) => p.careerTotals.average.toFixed(1),
        includeInOverallOnly: true,
      },
      {
        id: 'sr',
        label: 'Strike Rate',
        category: 'batting',
        getVal: (p) => p.careerTotals.strikeRate,
        formatVal: (p) => p.careerTotals.strikeRate.toFixed(1),
      },
      {
        id: 'boundaries',
        label: 'Boundaries (4s / 6s)',
        category: 'batting',
        getVal: (p) => p.careerTotals.fours + p.careerTotals.sixes,
        formatVal: (p) => `${p.careerTotals.fours} / ${p.careerTotals.sixes}`,
      },
      {
        id: 'fifties',
        label: '30s / 50s',
        category: 'batting',
        getVal: (p) => p.careerTotals.thirtiesPlus + p.careerTotals.fifties,
        formatVal: (p) => `${p.careerTotals.thirtiesPlus} / ${p.careerTotals.fifties}`,
        includeInOverallOnly: true,
      },
      {
        id: 'wickets',
        label: 'Wickets Taken',
        category: 'bowling',
        getVal: (p) => p.careerTotals.wickets,
        formatVal: (p) => String(p.careerTotals.wickets),
      },
      {
        id: 'overs',
        label: 'Overs Bowled',
        category: 'bowling',
        getVal: (p) => Number.parseFloat(p.careerTotals.oversBowled) || 0,
        formatVal: (p) => p.careerTotals.oversBowled,
      },
      {
        id: 'econ',
        label: 'Economy Rate',
        category: 'bowling',
        getVal: (p) => p.careerTotals.economy,
        formatVal: (p) => (p.careerTotals.economy > 0 ? p.careerTotals.economy.toFixed(2) : '—'),
        lowerIsBetter: true,
      },
      {
        id: 'bowlAvg',
        label: 'Bowling Average',
        category: 'bowling',
        getVal: (p) => p.careerTotals.bowlingAverage,
        formatVal: (p) =>
          p.careerTotals.bowlingAverage > 0 ? p.careerTotals.bowlingAverage.toFixed(1) : '—',
        lowerIsBetter: true,
      },
    ],
    [],
  );

  const visibleMetrics = useMemo(() => {
    const scopeFiltered = allMetrics.filter((m) => !(scope === 'match' && m.includeInOverallOnly));

    if (metricFocus === 'batting') {
      return scopeFiltered.filter((m) => m.category === 'batting' || m.category === 'general');
    }
    if (metricFocus === 'bowling') {
      return scopeFiltered.filter((m) => m.category === 'bowling' || m.category === 'general');
    }
    if (metricFocus === 'smart' && compared.length >= 2) {
      const hasBatFocus = compared.some((p) => p.role !== 'bowler');
      const hasBowlFocus = compared.some(
        (p) => p.role === 'bowler' || p.role === 'allrounder' || p.careerTotals.wickets > 0,
      );
      return scopeFiltered.filter((m) => {
        if (m.category === 'general') return true;
        if (m.category === 'batting') return hasBatFocus;
        return hasBowlFocus;
      });
    }
    return scopeFiltered;
  }, [allMetrics, scope, metricFocus, compared]);

  const chartMetric =
    metricFocus === 'bowling' ||
    (metricFocus === 'smart' && compared.length >= 2 && compared.every((p) => p.role === 'bowler'))
      ? {
          title: 'Wickets Taken Comparison',
          getVal: (p: PlayerProfileDto) => p.careerTotals.wickets,
        }
      : { title: 'Runs Scored Comparison', getVal: (p: PlayerProfileDto) => p.careerTotals.runs };

  const chartMax = Math.max(10, ...compared.map((p) => chartMetric.getVal(p)));

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-8">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-700/60 dark:bg-[#182233]/95">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
              <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
              Customizable Head-to-Head Analytics
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Player Comparison Dashboard
            </h1>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {scope === 'match' && comparison?.matchScope
              ? `Match Scoped: ${comparison.matchScope.matchTitle}`
              : 'Recorded Match Stats Only'}
          </span>
        </div>

        {/* Mode Switcher: Overall Recorded Stats vs Specific Match */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-y border-slate-200 py-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Comparison Scope:
            </span>
            <div
              role="group"
              aria-label="Comparison scope"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700/60 dark:bg-[#121b28]"
            >
              <button
                type="button"
                aria-pressed={scope === 'overall'}
                onClick={() => setScope('overall')}
                className={`rounded-md px-3 py-1.5 text-xs font-extrabold transition ${
                  scope === 'overall'
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                All-Time (Recorded)
              </button>
              <button
                type="button"
                aria-pressed={scope === 'match'}
                onClick={() => setScope('match')}
                className={`rounded-md px-3 py-1.5 text-xs font-extrabold transition ${
                  scope === 'match'
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Specific Match
              </button>
            </div>

            {scope === 'overall' ? (
              <select
                aria-label="Filter comparison by match format"
                value={selectedFormat}
                onChange={(e) => setSelectedFormat(e.target.value as MatchFormat | '')}
                className="min-h-[36px] rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 dark:border-slate-700/70 dark:bg-[#121b28] dark:text-slate-200"
              >
                <option value="">All Formats</option>
                {MATCH_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {f} Only
                  </option>
                ))}
              </select>
            ) : (
              <select
                aria-label="Select match for comparison"
                value={selectedMatchId}
                onChange={(e) => setSelectedMatchId(e.target.value)}
                className="min-h-[36px] max-w-xs rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 dark:border-slate-700/70 dark:bg-[#121b28] dark:text-slate-200"
              >
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.isContinuousDemo ? '[DEMO] ' : ''}
                    {m.title} ({m.format})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Metric Focus:
            </span>
            <div
              role="group"
              aria-label="Metric focus filter"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700/60 dark:bg-[#121b28]"
            >
              {(
                [
                  { key: 'smart', label: 'Role Smart' },
                  { key: 'batting', label: 'Batting' },
                  { key: 'bowling', label: 'Bowling' },
                  { key: 'all', label: 'All' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={metricFocus === opt.key}
                  onClick={() => setMetricFocus(opt.key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                    metricFocus === opt.key
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Player Slots */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2].map((slotIdx) => (
            <div key={slotIdx}>
              <label
                htmlFor={`compare-slot-${slotIdx}`}
                className="block text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400"
              >
                Player {slotIdx + 1} {slotIdx < 2 ? '(Required)' : '(Optional)'}
              </label>
              <select
                id={`compare-slot-${slotIdx}`}
                value={selectedIds[slotIdx] ?? ''}
                onChange={(e) => setSlot(slotIdx, e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700/70 dark:bg-[#121b28] dark:text-white"
              >
                {slotIdx >= 2 && <option value="">— None —</option>}
                {directory.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.teamShortName} • {p.role})
                  </option>
                ))}
              </select>
            </div>
          ))}

          <div className="flex items-end">
            <button
              type="button"
              disabled={loading || selectedIds.length < 2}
              onClick={() => void runCompare(selectedIds, scope, selectedMatchId, selectedFormat)}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-xs font-extrabold text-white transition hover:bg-emerald-500 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh Comparison
            </button>
          </div>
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

      {compared.length >= 2 && (
        <>
          {/* Scope Provenance Notice */}
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:text-slate-300"
          >
            <span>
              {scope === 'match' && comparison?.matchScope
                ? `Displaying single-match statistics strictly from "${comparison.matchScope.matchTitle}"${
                    comparison.matchScope.isContinuousDemo ? ' (Simulated Demo Data)' : ''
                  }.`
                : `Displaying cumulative Krikbuzz Live totals${
                    selectedFormat ? ` (${selectedFormat} only)` : ' across recorded matches'
                  }. External international career history is intentionally omitted.`}
            </span>
          </div>

          {/* Visual SVG Head-to-Head Chart + Spotlight Cards */}
          <section className="grid gap-4 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5 dark:border-slate-700/60 dark:bg-[#182233]/95">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <BarChart3 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {chartMetric.title}
              </h2>
              <svg
                role="img"
                aria-label={chartMetric.title}
                viewBox="0 0 360 170"
                className="mt-4 h-44 w-full"
              >
                {compared.map((p, idx) => {
                  const val = chartMetric.getVal(p);
                  const barWidth = Math.max(8, Math.round((val / chartMax) * 210));
                  const y = idx * 42 + 16;
                  const fill = COMPARE_COLORS[idx % COMPARE_COLORS.length] ?? '#10b981';
                  return (
                    <g key={p.id}>
                      <text
                        x={4}
                        y={y + 15}
                        className="fill-slate-700 text-[11px] font-bold dark:fill-slate-200"
                      >
                        {p.name.slice(0, 13)}
                      </text>
                      <rect
                        x={108}
                        y={y + 2}
                        width={210}
                        height={18}
                        rx={4}
                        className="fill-slate-100 dark:fill-slate-800"
                      />
                      <rect x={108} y={y + 2} width={barWidth} height={18} rx={4} fill={fill} />
                      <text
                        x={326}
                        y={y + 15}
                        className="fill-slate-900 text-[11px] font-black dark:fill-white"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
              {compared.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenPlayer(p.id)}
                  className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
                >
                  <PlayerVisual
                    name={p.name}
                    teamShortName={p.teamShortName}
                    teamColorHex={p.teamColorHex}
                    role={p.role}
                    jerseyNumber={p.jerseyNumber}
                    battingOrder={p.battingOrder}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length],
                        }}
                      />
                      <p className="truncate text-sm font-black text-slate-900 dark:text-white">
                        {p.name}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {p.teamShortName} • {p.role}
                    </p>
                    <p className="tabular-nums mt-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                      {p.careerTotals.runs}r ({p.careerTotals.ballsFaced}b) •{' '}
                      {p.careerTotals.wickets}w
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Detailed Matrix Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-700/55 dark:bg-[#121b28]">
                  <tr>
                    <th className="px-4 py-3.5 text-xs font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                      Metric
                    </th>
                    {compared.map((p) => (
                      <th key={p.id} className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => onOpenPlayer(p.id)}
                          className="text-left hover:underline"
                        >
                          <span className="block text-sm font-black text-slate-900 dark:text-white">
                            {p.name}
                          </span>
                          <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {p.teamShortName} • {p.role}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleMetrics.map((metric) => {
                    const vals = compared.map((p) => metric.getVal(p));
                    const positiveVals = vals.filter((v) => v > 0);
                    const bestVal =
                      positiveVals.length === 0
                        ? null
                        : metric.lowerIsBetter
                          ? Math.min(...positiveVals)
                          : Math.max(...positiveVals);
                    const maxScale = Math.max(1, ...vals);

                    return (
                      <tr key={metric.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3.5 font-semibold text-slate-700 dark:text-slate-300">
                          {metric.label}
                        </td>
                        {compared.map((p, idx) => {
                          const raw = metric.getVal(p);
                          const isLeader = bestVal !== null && raw > 0 && raw === bestVal;
                          const pct = Math.min(100, Math.round((raw / maxScale) * 100));
                          return (
                            <td key={p.id} className="px-4 py-3.5">
                              <span
                                className={`tabular-nums font-extrabold ${
                                  isLeader
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {metric.formatVal(p)}
                              </span>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: isLeader
                                      ? (COMPARE_COLORS[idx % COMPARE_COLORS.length] ?? '#10b981')
                                      : '#94a3b8',
                                  }}
                                />
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
