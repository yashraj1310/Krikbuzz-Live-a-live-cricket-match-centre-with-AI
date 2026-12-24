import { Bot, Clock, AlertTriangle } from 'lucide-react';
import type { BallWireEvent } from '@krikbuzz/shared';

interface BallFeedPanelProps {
  balls: BallWireEvent[];
}

function CommentaryBadge({ status }: { status: BallWireEvent['commentaryStatus'] }) {
  if (status === 'generated') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
        <Bot className="h-3 w-3" aria-hidden="true" />
        AI Commentary
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
        <Clock className="h-3 w-3" aria-hidden="true" />
        AI Pending
      </span>
    );
  }
  if (status === 'unavailable_quota') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        AI Quota Unavailable
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
      AI Unavailable
    </span>
  );
}

export function BallFeedPanel({ balls }: BallFeedPanelProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  if (ordered.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
        Waiting for the opening delivery of this match...
      </div>
    );
  }

  return (
    <div className="space-y-3" aria-label="Ball-by-ball commentary feed">
      {ordered.map((ball) => {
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
              : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200';

        return (
          <article
            key={ball.seq}
            className="kb-animate-in rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-slate-700"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="tabular-nums rounded-lg bg-slate-100 px-2 py-1 text-xs font-extrabold text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {ball.overs}
                </span>
                <span
                  className={`tabular-nums inline-flex h-7 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-extrabold ${badgeColor}`}
                >
                  {badgeText}
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
                    {ball.bowlerName} to {ball.batterName}
                  </p>
                  <p className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    Inn {ball.innings} • Score {ball.score}/{ball.wickets} • seq #{ball.seq}
                  </p>
                </div>
              </div>

              <CommentaryBadge status={ball.commentaryStatus} />
            </div>

            <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {ball.commentary ??
                (ball.commentaryStatus === 'pending'
                  ? 'AI commentary is generating asynchronously for this delivery...'
                  : 'AI commentary is unavailable for this delivery due to free-tier quota limits.')}
            </p>
          </article>
        );
      })}
    </div>
  );
}
