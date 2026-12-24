import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BarChart3,
  GitCompareArrows,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { PlayerProfileDto } from '@krikbuzz/shared';
import { api } from '../lib/api';
import { PlayerVisual } from './PlayerVisual';

interface PlayerProfilePageProps {
  playerId: string;
  onBack: () => void;
  onOpenMatch: (matchId: string) => void;
  onCompareWith: (playerId: string) => void;
}

export function PlayerProfilePage({
  playerId,
  onBack,
  onOpenMatch,
  onCompareWith,
}: PlayerProfilePageProps) {
  const [player, setPlayer] = useState<PlayerProfileDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'batting' | 'bowling'>('batting');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPlayerProfile(playerId);
      setPlayer(res.player);
      setActiveTab(res.player.role === 'bowler' ? 'bowling' : 'batting');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load player profile');
    } finally {
      setLoading(false);
    }
  }, [playerId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-900" />
        <div className="h-56 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-900" />
      </main>
    );
  }

  if (error || !player) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-center">
        <div className="rounded-2xl border border-rose-500/40 bg-white p-6 dark:bg-slate-900">
          <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
            {error ?? 'Player not found'}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-4 min-h-[40px] rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
          >
            Back to Directory
          </button>
        </div>
      </main>
    );
  }

  const maxRunsChart = Math.max(10, ...player.recentInnings.map((inn) => inn.runsScored));
  const initials = player.name
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
    .slice(0, 2);

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All Players
        </button>

        <button
          type="button"
          onClick={() => onCompareWith(player.id)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
        >
          <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
          Compare Player
        </button>
      </div>

      {/* BD.Cricket-inspired editorial hero banner with giant jersey watermark + live format matrix */}
      <section className="relative overflow-hidden rounded-3xl border border-emerald-800/40 bg-gradient-to-br from-[#234d46] via-[#1c3d3b] to-[#12262e] p-6 text-white shadow-xl sm:p-8">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-4 left-6 text-[120px] leading-none font-black tracking-tighter text-white/10 select-none sm:text-[180px]"
        >
          {initials}
          {player.jerseyNumber ?? player.battingOrder}
        </span>

        <div className="relative z-10 grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-6">
            <div className="flex items-start gap-4">
              <PlayerVisual
                name={player.name}
                teamShortName={player.teamShortName}
                teamColorHex={player.teamColorHex}
                role={player.role}
                jerseyNumber={player.jerseyNumber}
                battingOrder={player.battingOrder}
                size="lg"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded px-2.5 py-1 text-xs font-black text-white shadow-sm"
                    style={{ backgroundColor: player.teamColorHex }}
                  >
                    {player.teamShortName}
                  </span>
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-100">
                    {player.country} • {player.role}
                  </span>
                  {player.jerseyNumber !== null && (
                    <span className="tabular-nums rounded-full bg-black/25 px-3 py-1 text-xs font-bold text-white">
                      #{player.jerseyNumber}
                    </span>
                  )}
                </div>

                <h1 className="mt-2.5 text-3xl font-black tracking-tight uppercase sm:text-4xl">
                  {player.name}
                </h1>
              </div>
            </div>

            <p className="max-w-lg text-sm leading-relaxed text-emerald-50/90">
              {player.bioSummary ?? `${player.teamName} ${player.role}.`}
            </p>

            <div className="flex flex-wrap gap-2 pt-1 text-xs text-emerald-100/90">
              <span className="rounded-lg bg-black/25 px-3 py-1.5 font-semibold">
                Batting: {player.battingStyle ?? 'Right-hand bat'}
              </span>
              <span className="rounded-lg bg-black/25 px-3 py-1.5 font-semibold">
                Bowling: {player.bowlingStyle ?? 'Squad option'}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-black/30 p-5 lg:col-span-6">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-emerald-200">
              Krikbuzz Format Breakdown
            </h2>

            {player.formatBreakdown.length === 0 ? (
              <p className="mt-3 text-xs text-emerald-100/80">
                No match deliveries recorded for this player yet. Watch or simulate a match to build
                verified format statistics.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/15 text-[11px] uppercase text-emerald-200/80">
                    <tr>
                      <th className="py-2 pr-2">Format</th>
                      <th className="px-2 py-2 text-right">Mat</th>
                      <th className="px-2 py-2 text-right">Runs</th>
                      <th className="px-2 py-2 text-right">HS</th>
                      <th className="px-2 py-2 text-right">SR</th>
                      <th className="px-2 py-2 text-right">Wkts</th>
                      <th className="py-2 pl-2 text-right">Econ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {player.formatBreakdown.map((f) => (
                      <tr key={f.format}>
                        <td className="py-2 pr-2 font-bold text-white">{f.format}</td>
                        <td className="tabular-nums px-2 py-2 text-right">{f.matches}</td>
                        <td className="tabular-nums px-2 py-2 text-right font-bold">{f.runs}</td>
                        <td className="tabular-nums px-2 py-2 text-right">{f.highestScore}</td>
                        <td className="tabular-nums px-2 py-2 text-right">
                          {f.strikeRate.toFixed(1)}
                        </td>
                        <td className="tabular-nums px-2 py-2 text-right font-bold text-emerald-300">
                          {f.wickets}
                        </td>
                        <td className="tabular-nums py-2 pl-2 text-right">
                          {f.economy.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      <div
        role="status"
        className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-900 dark:text-emerald-200"
      >
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>{player.dataProvenanceNote}</span>
      </div>

      {/* Stat Cards & Recent Form SVG Visualization */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <BarChart3 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Career Match Summary
            </h2>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
              {(['batting', 'bowling'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-lg px-3 py-1 text-xs font-bold capitalize transition ${
                    activeTab === tab
                      ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'batting' ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Matches', value: player.careerTotals.matches },
                { label: 'Innings', value: player.careerTotals.innings },
                { label: 'Runs', value: player.careerTotals.runs },
                { label: 'Highest', value: player.careerTotals.highestScore },
                { label: 'Average', value: player.careerTotals.average.toFixed(1) },
                { label: 'Strike Rate', value: player.careerTotals.strikeRate.toFixed(1) },
                { label: 'Fours (4s)', value: player.careerTotals.fours },
                { label: 'Sixes (6s)', value: player.careerTotals.sixes },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <span className="block text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {stat.label}
                  </span>
                  <span className="tabular-nums mt-1 block text-xl font-black text-slate-900 dark:text-white">
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                { label: 'Wickets', value: player.careerTotals.wickets },
                { label: 'Overs', value: player.careerTotals.oversBowled },
                { label: 'Runs Conceded', value: player.careerTotals.runsConceded },
                { label: 'Economy', value: player.careerTotals.economy.toFixed(2) },
                { label: 'Bowl Avg', value: player.careerTotals.bowlingAverage.toFixed(1) },
                { label: 'Best Figures', value: player.careerTotals.bestBowling },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <span className="block text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {stat.label}
                  </span>
                  <span className="tabular-nums mt-1 block text-xl font-black text-slate-900 dark:text-white">
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Award className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              Verified Milestones
            </h3>
            {player.milestones.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Milestones unlock as match innings accumulate in the database.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {player.milestones.map((m) => (
                  <span
                    key={m}
                    className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-300"
                  >
                    {m}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Recent Form (Last {player.recentInnings.length} Innings)
          </h2>

          {player.recentInnings.length === 0 ? (
            <div className="mt-4 flex h-44 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              No recent innings recorded yet.
            </div>
          ) : (
            <>
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70">
                <svg
                  role="img"
                  aria-label={`Runs scored across last ${player.recentInnings.length} innings`}
                  viewBox={`0 0 ${Math.max(240, player.recentInnings.length * 42)} 120`}
                  className="h-32 w-full"
                >
                  {player.recentInnings
                    .slice()
                    .reverse()
                    .map((inn, idx) => {
                      const barHeight = Math.max(
                        6,
                        Math.round((inn.runsScored / maxRunsChart) * 78),
                      );
                      const x = idx * 40 + 12;
                      const y = 94 - barHeight;
                      return (
                        <g key={`${inn.matchId}-${inn.cycleNumber}-${inn.inningsNumber}`}>
                          <rect
                            x={x}
                            y={y}
                            width={24}
                            height={barHeight}
                            rx={4}
                            className="fill-emerald-500"
                          />
                          <text
                            x={x + 12}
                            y={y - 4}
                            textAnchor="middle"
                            className="fill-slate-600 text-[9px] font-bold dark:fill-slate-300"
                          >
                            {inn.runsScored}
                          </text>
                          <text
                            x={x + 12}
                            y={112}
                            textAnchor="middle"
                            className="fill-slate-400 text-[8px]"
                          >
                            C{inn.cycleNumber}
                          </text>
                        </g>
                      );
                    })}
                </svg>
              </div>

              <div className="mt-3 max-h-48 space-y-2 overflow-y-auto pr-1">
                {player.recentInnings.map((inn) => (
                  <button
                    key={`${inn.matchId}-${inn.cycleNumber}-${inn.inningsNumber}`}
                    type="button"
                    onClick={() => onOpenMatch(inn.matchId)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition hover:border-emerald-500/50 dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {inn.matchTitle} ({inn.format})
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Cycle #{inn.cycleNumber} • Inn {inn.inningsNumber}
                      </p>
                    </div>
                    <div className="tabular-nums text-right">
                      <p className="font-extrabold text-slate-900 dark:text-white">
                        {inn.runsScored} ({inn.ballsFaced})
                      </p>
                      {inn.oversBowled !== '0.0' && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          {inn.wicketsTaken}/{inn.runsConceded} ({inn.oversBowled} ov)
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
