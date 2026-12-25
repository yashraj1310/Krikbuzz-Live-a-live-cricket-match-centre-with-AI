import type { ReactNode } from 'react';
import { RefreshCw, Trophy, Wifi, WifiOff } from 'lucide-react';
import type { BallWireEvent } from '@krikbuzz/shared';
import { useAnimatedNumber } from '../hooks/useInteractions';
import type { ConnectionState } from '../hooks/useMatchSocket';
import type { MatchSummary } from '../lib/types';

interface ScoreboardHeaderProps {
  match: MatchSummary;
  recentBalls: BallWireEvent[];
  connectionState: ConnectionState;
  lastSeq: number;
  isCachedOffline?: boolean;
  lastSyncedAt?: string | null;
  pushSlot?: ReactNode;
}

function getBallChipLabel(ball: BallWireEvent): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return `${ball.runs}WD`;
  if (ball.extraType === 'no_ball') return `${ball.runs}NB`;
  if (ball.extraType === 'bye') return `${ball.runs}B`;
  if (ball.extraType === 'leg_bye') return `${ball.runs}LB`;
  return String(ball.runs);
}

function getBallChipStyle(ball: BallWireEvent): string {
  if (ball.isWicket) return 'bg-rose-600 text-white border-rose-500';
  if (ball.batterRuns === 6)
    return 'bg-emerald-500 text-slate-950 border-emerald-300 font-extrabold';
  if (ball.batterRuns === 4) return 'bg-sky-500 text-slate-950 border-sky-300 font-extrabold';
  if (!ball.isLegal) return 'bg-amber-500/20 text-amber-200 border-amber-400/40';
  if (ball.runs === 0) return 'bg-slate-800/80 text-slate-300 border-slate-700';
  return 'bg-slate-700 text-white border-slate-600';
}

export function ScoreboardHeader({
  match,
  recentBalls,
  connectionState,
  lastSeq,
  isCachedOffline = false,
  lastSyncedAt = null,
  pushSlot,
}: ScoreboardHeaderProps) {
  const sb = match.scoreboard;
  const animatedRuns = useAnimatedNumber(sb?.runs ?? 0);
  const lastSix = recentBalls.slice(-6);
  const latestBall = recentBalls[recentBalls.length - 1];

  const liveAnnouncement = sb
    ? `${sb.battingTeamShortName} ${sb.runs} for ${sb.wickets} in ${sb.overs} overs. ${
        latestBall
          ? `Latest ball: ${latestBall.bowlerName} to ${latestBall.batterName}, ${
              latestBall.isWicket ? 'Wicket!' : `${latestBall.runs} runs.`
            }`
          : ''
      }`
    : match.title;

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-emerald-400/20 bg-gradient-to-br from-[#132c30] via-[#17253a] to-[#121b2c] p-5 text-white shadow-xl shadow-slate-950/20 sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-emerald-400/10 blur-3xl"
      />
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-100">
            {match.format} • {match.oversPerInnings} Overs
          </span>
          {match.isContinuousDemo ? (
            <span className="rounded-md border border-amber-400/25 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold uppercase text-amber-200">
              Simulated Demo • Cycle #{match.cycleNumber}
            </span>
          ) : (
            <span className="rounded-md border border-sky-400/25 bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold uppercase text-sky-200">
              Custom Fixture
            </span>
          )}
          <span className="tabular-nums min-w-[84px] rounded-md border border-white/10 bg-white/[0.06] px-2.5 py-1 text-center font-mono text-[11px] text-slate-200">
            seq:{lastSeq}
          </span>
          {lastSyncedAt && (
            <span className="tabular-nums min-w-[128px] rounded-md border border-white/10 bg-white/[0.06] px-2.5 py-1 text-center text-[11px] text-slate-200">
              Updated {new Date(lastSyncedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {pushSlot}

          {connectionState === 'live' && !isCachedOffline ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300 ring-1 ring-emerald-400/45">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              LIVE
            </span>
          ) : connectionState === 'reconnecting' || connectionState === 'connecting' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-200 ring-1 ring-amber-400/40">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {connectionState === 'reconnecting' ? 'RECONNECTING' : 'CONNECTING'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-200 ring-1 ring-rose-400/40">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              OFFLINE{isCachedOffline ? ' (CACHED)' : ''}
            </span>
          )}
        </div>
      </div>

      {isCachedOffline && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-amber-400/35 bg-amber-950/50 px-3.5 py-2 text-xs text-amber-200"
        >
          Offline — Showing last cached scorecard
          {lastSyncedAt ? ` (Synced at ${new Date(lastSyncedAt).toLocaleTimeString()})` : ''}. Live
          updates and submissions are paused until you reconnect.
        </div>
      )}

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-sm font-semibold text-slate-300 sm:text-base">{match.title}</h1>
          {sb ? (
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <span className="text-xl font-black text-emerald-300">{sb.battingTeamShortName}</span>
              <span className="tabular-nums text-4xl font-black tracking-tight text-white sm:text-5xl">
                {animatedRuns}/{sb.wickets}
              </span>
              <span className="tabular-nums text-base font-semibold text-slate-300 sm:text-lg">
                ({sb.overs} / {match.oversPerInnings} ov)
              </span>
            </div>
          ) : (
            <p className="mt-2 text-lg font-bold text-slate-300">Match initializing...</p>
          )}
        </div>

        {sb && (
          <div className="flex flex-wrap gap-2.5 text-xs sm:justify-end sm:text-sm">
            <div className="min-w-[74px] rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2 text-center backdrop-blur-sm">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-300">
                CRR
              </span>
              <span className="tabular-nums font-extrabold text-white">
                {sb.runRate.toFixed(2)}
              </span>
            </div>

            {match.targetRuns !== null && (
              <div className="min-w-[74px] rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2 text-center backdrop-blur-sm">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  Target
                </span>
                <span className="tabular-nums font-extrabold text-amber-300">
                  {match.targetRuns}
                </span>
              </div>
            )}

            {sb.requiredRunRate !== null && (
              <div className="min-w-[74px] rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2 text-center backdrop-blur-sm">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  RRR
                </span>
                <span className="tabular-nums font-extrabold text-emerald-300">
                  {sb.requiredRunRate.toFixed(2)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {match.resultText && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-sm font-bold text-amber-200">
          <Trophy className="h-4 w-4 text-amber-300" aria-hidden="true" />
          <span>{match.resultText}</span>
        </div>
      )}

      {sb && (
        <div className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-200">
            <span>
              <span className="text-slate-400">Bat:</span>{' '}
              <strong className="text-white">{sb.strikerName}*</strong>, {sb.nonStrikerName}
            </span>
            <span>
              <span className="text-slate-400">Bowl:</span>{' '}
              <strong className="text-white">{sb.bowlerName}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto" aria-label="Recent deliveries">
            <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Recent:
            </span>
            {lastSix.length === 0 ? (
              <span className="text-xs text-slate-400">No balls bowled yet</span>
            ) : (
              lastSix.map((ball) => (
                <span
                  key={ball.seq}
                  title={`Ball ${ball.overs} (seq ${ball.seq})`}
                  className={`tabular-nums inline-flex h-7 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-bold ${getBallChipStyle(ball)}`}
                >
                  {getBallChipLabel(ball)}
                </span>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
