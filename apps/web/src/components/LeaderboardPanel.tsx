import { Medal, Trophy } from 'lucide-react';
import type { LeaderboardRowDto } from '@krikbuzz/shared';

interface LeaderboardPanelProps {
  leaderboard: LeaderboardRowDto[];
  currentUserId: string | null;
  loading?: boolean;
}

export function LeaderboardPanel({
  leaderboard,
  currentUserId,
  loading = false,
}: LeaderboardPanelProps) {
  if (loading && leaderboard.length === 0) {
    return (
      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
        <div className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
        <div className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  if (leaderboard.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-700/60 dark:bg-[#182233]/95">
        <Trophy className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
          No leaderboard scores yet
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Scores appear live after each predicted over finishes.
        </p>
      </div>
    );
  }

  return (
    <section
      aria-label="Prediction leaderboard"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-700/55">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
          <Trophy className="h-4 w-4 text-amber-500" aria-hidden="true" />
          Live Prediction Leaderboard
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {leaderboard.length} ranked fans
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-700/55 dark:bg-[#121b28] dark:text-slate-400">
            <tr>
              <th scope="col" className="px-4 py-2.5">
                Rank
              </th>
              <th scope="col" className="px-4 py-2.5">
                Fan
              </th>
              <th scope="col" className="px-4 py-2.5 text-right">
                Exact
              </th>
              <th scope="col" className="px-4 py-2.5 text-right">
                Close
              </th>
              <th scope="col" className="px-4 py-2.5 text-right">
                Total Picks
              </th>
              <th scope="col" className="px-4 py-2.5 text-right">
                Points
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {leaderboard.map((row) => {
              const isMe = currentUserId !== null && row.userId === currentUserId;
              return (
                <tr
                  key={row.userId}
                  className={
                    isMe ? 'bg-emerald-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="tabular-nums px-4 py-3 font-bold text-slate-800 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      {row.rank <= 3 && (
                        <Medal
                          className={`h-4 w-4 ${
                            row.rank === 1
                              ? 'text-amber-500'
                              : row.rank === 2
                                ? 'text-slate-400'
                                : 'text-amber-700'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      #{row.rank}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                    <span>{row.name}</span>
                    {isMe && (
                      <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                        You
                      </span>
                    )}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-300">
                    {row.exactHits}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-semibold text-sky-700 dark:text-sky-300">
                    {row.adjacentHits}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-slate-500 dark:text-slate-400">
                    {row.predictionsCount}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-black text-slate-900 dark:text-white">
                    {row.points}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
