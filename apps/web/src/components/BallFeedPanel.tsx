import { Activity, Bot, Clock, Info } from 'lucide-react';
import type { BallWireEvent } from '@krikbuzz/shared';

interface BallFeedPanelProps {
  balls: BallWireEvent[];
}

function formatDeliverySummary(ball: BallWireEvent): string {
  const prefix = `${ball.overs} ${ball.bowlerName} to ${ball.batterName}`;
  if (ball.isWicket) {
    return `${prefix} — OUT (${ball.wicketType ?? 'dismissed'}). Score moves to ${ball.score}/${ball.wickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `${prefix} — Wide (${ball.runs} run${ball.runs === 1 ? '' : 's'}), ${ball.score}/${ball.wickets}.`;
  }
  if (ball.extraType === 'no_ball') {
    return `${prefix} — No ball (${ball.runs} run${ball.runs === 1 ? '' : 's'}), ${ball.score}/${ball.wickets}.`;
  }
  if (ball.batterRuns === 6) {
    return `${prefix} — Maximum for SIX! Score ${ball.score}/${ball.wickets} (RR ${ball.runRate.toFixed(2)}).`;
  }
  if (ball.batterRuns === 4) {
    return `${prefix} — Boundary for FOUR, ${ball.score}/${ball.wickets}.`;
  }
  if (ball.runs === 0) {
    return `${prefix} — Dot ball, ${ball.score}/${ball.wickets}.`;
  }
  return `${prefix} — ${ball.runs} run${ball.runs === 1 ? '' : 's'}, ${ball.score}/${ball.wickets}.`;
}

function CommentaryBadge({
  status,
  isRecentPending,
}: {
  status: BallWireEvent['commentaryStatus'];
  isRecentPending: boolean;
}) {
  if (status === 'generated') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
        <Bot className="h-3 w-3" aria-hidden="true" />
        AI Commentary
      </span>
    );
  }
  if (status === 'pending' && isRecentPending) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-[#233147] dark:text-slate-300">
        <Clock className="h-3 w-3" aria-hidden="true" />
        AI Syncing
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-[#233147] dark:text-slate-300">
      <Activity className="h-3 w-3" aria-hidden="true" />
      Match Feed
    </span>
  );
}

export function BallFeedPanel({ balls }: BallFeedPanelProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);
  const hasQuotaPause = ordered.some((b) => b.commentaryStatus === 'unavailable_quota');

  if (ordered.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:text-slate-400">
        Waiting for the opening delivery of this match...
      </div>
    );
  }

  return (
    <div className="space-y-3" aria-label="Ball-by-ball commentary feed">
      {hasQuotaPause && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600 dark:border-slate-700/60 dark:bg-[#152030] dark:text-slate-300">
          <Info
            className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          <span>
            Live AI commentary is taking a breather on the daily limit — verified ball-by-ball
            telemetry continues smoothly.
          </span>
        </div>
      )}

      {ordered.map((ball, index) => {
        const badgeText = ball.isWicket
          ? 'W'
          : ball.extraType === 'wide'
            ? `${ball.runs}wd`
            : ball.extraType === 'no_ball'
              ? `${ball.runs}nb`
              : String(ball.runs);

        const badgeColor = ball.isWicket
          ? 'bg-rose-600 text-white'
          : ball.batterRuns === 6
            ? 'bg-emerald-500 text-slate-950'
            : ball.batterRuns === 4
              ? 'bg-sky-500 text-slate-950'
              : 'bg-slate-100 text-slate-800 dark:bg-[#233147] dark:text-slate-200';

        const displayLine =
          ball.commentaryStatus === 'generated' && ball.commentary
            ? ball.commentary
            : formatDeliverySummary(ball);

        return (
          <article
            key={ball.seq}
            className="kb-animate-in rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:border-slate-300 dark:border-slate-700/55 dark:bg-[#182233]/95 dark:hover:border-slate-600/80"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="tabular-nums shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-xs font-extrabold text-slate-800 dark:bg-[#121b28] dark:text-slate-200">
                  {ball.overs}
                </span>
                <span
                  className={`tabular-nums inline-flex h-7 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${badgeColor}`}
                >
                  {badgeText}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                    {ball.bowlerName} to {ball.batterName}
                  </p>
                  <p className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    Inn {ball.innings} • Score {ball.score}/{ball.wickets} • seq #{ball.seq}
                  </p>
                </div>
              </div>

              <CommentaryBadge status={ball.commentaryStatus} isRecentPending={index < 2} />
            </div>

            <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {displayLine}
            </p>
          </article>
        );
      })}
    </div>
  );
}
