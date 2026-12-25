import { Clock, FileText, Sparkles } from 'lucide-react';
import type { InningsSummaryDto } from '@krikbuzz/shared';
import type { InningsCard, TeamBadge } from '../lib/types';

interface MatchSummaryPanelProps {
  innings: InningsCard[];
  summaries: InningsSummaryDto[];
  teamA: TeamBadge;
  teamB: TeamBadge;
  onOpenPlayer?: (playerId: string) => void;
}

export function InningsScorecardTables({
  innings,
  teamA,
  teamB,
  onOpenPlayer,
}: Omit<MatchSummaryPanelProps, 'summaries'>) {
  const teamMap = new Map<string, TeamBadge>([
    [teamA.id, teamA],
    [teamB.id, teamB],
  ]);

  if (innings.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:text-slate-400">
        Scorecard details will appear once play begins.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {innings.map((inn) => {
        const battingTeam = teamMap.get(inn.battingTeamId);
        return (
          <section
            key={inn.inningsNumber}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700/55 dark:bg-[#131c2b]">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                <FileText
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                {battingTeam ? battingTeam.name : `Innings ${inn.inningsNumber}`} — Innings{' '}
                {inn.inningsNumber}
              </h3>
              <div className="tabular-nums text-xs font-extrabold text-slate-800 sm:text-sm dark:text-slate-100">
                {inn.totalRuns}/{inn.wickets}{' '}
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  ({inn.overs} ov • RR {inn.runRate.toFixed(2)} • Extras {inn.extras})
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-700/55 dark:bg-[#141d2d] dark:text-slate-400">
                  <tr>
                    <th scope="col" className="px-4 py-2">
                      Batter
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      R
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      B
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      4s
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      6s
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      SR
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {inn.battingCard.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-4 text-center text-slate-500 dark:text-slate-400"
                      >
                        No batters have faced a delivery yet.
                      </td>
                    </tr>
                  ) : (
                    inn.battingCard.map((b) => (
                      <tr key={b.playerId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5">
                          {onOpenPlayer ? (
                            <button
                              type="button"
                              onClick={() => onOpenPlayer(b.playerId)}
                              className="text-left font-bold text-slate-900 hover:text-emerald-700 hover:underline dark:text-white dark:hover:text-emerald-400"
                            >
                              {b.name}
                              {b.isOnStrike ? ' *' : ''}
                            </button>
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-white">
                              {b.name}
                              {b.isOnStrike ? ' *' : ''}
                            </span>
                          )}
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                            {b.isOut ? (b.dismissalText ?? 'out') : 'not out'}
                          </span>
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-bold text-slate-900 dark:text-white">
                          {b.runs}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {b.balls}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {b.fours}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {b.sixes}
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {b.strikeRate.toFixed(1)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-700/55 dark:bg-[#141d2d] dark:text-slate-400">
                  <tr>
                    <th scope="col" className="px-4 py-2">
                      Bowler
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      O
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      R
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      W
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      Econ
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {inn.bowlingCard.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-4 text-center text-slate-500 dark:text-slate-400"
                      >
                        No overs bowled yet.
                      </td>
                    </tr>
                  ) : (
                    inn.bowlingCard.map((bw) => (
                      <tr
                        key={bw.playerId}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-2.5">
                          {onOpenPlayer ? (
                            <button
                              type="button"
                              onClick={() => onOpenPlayer(bw.playerId)}
                              className="text-left font-bold text-slate-900 hover:text-emerald-700 hover:underline dark:text-white dark:hover:text-emerald-400"
                            >
                              {bw.name}
                              {bw.isCurrentBowler ? ' •' : ''}
                            </button>
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-white">
                              {bw.name}
                              {bw.isCurrentBowler ? ' •' : ''}
                            </span>
                          )}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {bw.overs}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {bw.runsConceded}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-bold text-emerald-700 dark:text-emerald-300">
                          {bw.wickets}
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {bw.economy.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function buildScorecardHighlights(inn: InningsCard | undefined): string[] {
  if (!inn) return [];
  const items: string[] = [
    `Posted ${inn.totalRuns}/${inn.wickets} in ${inn.overs} overs at a run rate of ${inn.runRate.toFixed(2)} (${inn.extras} extras).`,
  ];
  const topBatter = [...inn.battingCard].sort((a, b) => b.runs - a.runs)[0];
  if (topBatter && topBatter.balls > 0) {
    items.push(
      `Top scorer: ${topBatter.name} made ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours}x4, ${topBatter.sixes}x6).`,
    );
  }
  const topBowler = [...inn.bowlingCard].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded,
  )[0];
  if (topBowler) {
    items.push(
      `Best bowling: ${topBowler.name} returned ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs (Econ ${topBowler.economy.toFixed(2)}).`,
    );
  }
  return items;
}

export function MatchSummaryPanel({
  innings,
  summaries,
  teamA,
  teamB,
  onOpenPlayer,
}: MatchSummaryPanelProps) {
  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-700/60 dark:bg-[#182233]/95">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
          <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          Innings Highlights &amp; Recap
        </h2>

        {summaries.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 dark:border-slate-700/55 dark:bg-[#121b28] dark:text-slate-400">
            Three key highlights appear automatically as soon as an innings concludes.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {summaries.map((sum) => {
              const matchingInnings = innings.find((i) => i.inningsNumber === sum.inningsNumber);
              const fallbackHighlights = buildScorecardHighlights(matchingInnings);
              const displayHighlights =
                sum.highlights && sum.highlights.length > 0 ? sum.highlights : fallbackHighlights;

              return (
                <article
                  key={sum.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700/55 dark:bg-[#121b28]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Innings {sum.inningsNumber} Summary
                    </h3>
                    {sum.status === 'generated' ? (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        AI Summary
                      </span>
                    ) : sum.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-2 py-0.5 text-[10px] text-slate-700 dark:bg-[#233147] dark:text-slate-300">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        Generating
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-800 dark:text-sky-300">
                        Scorecard Recap
                      </span>
                    )}
                  </div>

                  {displayHighlights.length > 0 ? (
                    <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700 sm:text-sm dark:text-slate-200">
                      {displayHighlights.map((highlight, idx) => (
                        <li key={idx}>{highlight}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      Summary highlights are being prepared from match statistics.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <InningsScorecardTables
        innings={innings}
        teamA={teamA}
        teamB={teamB}
        onOpenPlayer={onOpenPlayer}
      />
    </div>
  );
}
