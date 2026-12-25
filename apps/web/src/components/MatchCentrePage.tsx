import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeft,
  Award,
  BarChart3,
  Bot,
  ClipboardList,
  FileText,
  MessageSquare,
  RefreshCw,
  Trophy,
  WifiOff,
} from 'lucide-react';
import type { PublicUser } from '@krikbuzz/shared';
import { useMatchRealtime } from '../hooks/useMatchSocket';
import {
  loadCachedScorecard,
  saveCachedScorecard,
  type CachedScorecardEntry,
} from '../lib/offlineCache';
import type { FullMatchScorecard } from '../lib/types';
import { AskMatchPanel } from './AskMatchPanel';
import { BallFeedPanel } from './BallFeedPanel';
import { ChatPanel } from './ChatPanel';
import { LeaderboardPanel } from './LeaderboardPanel';
import { InningsScorecardTables, MatchSummaryPanel } from './MatchSummaryPanel';
import { PredictionsPanel } from './PredictionsPanel';
import { ScoreboardHeader } from './ScoreboardHeader';

type MatchTabKey = 'feed' | 'scorecard' | 'predict' | 'leaderboard' | 'chat' | 'ask' | 'summary';

interface MatchCentrePageProps {
  matchId: string;
  token: string | null;
  user: PublicUser | null;
  onNavigate: (path: string) => void;
  offlineFallback?: { scorecard: FullMatchScorecard; lastSyncedAt: string | null } | null;
  onScorecardSynced?: (scorecard: FullMatchScorecard) => void;
  pushSlot?: ReactNode;
  voiceSlot?: (params: {
    onTranscript: (question: string) => void;
    latestAnswer: string | null;
    disabled: boolean;
  }) => ReactNode;
}

const TABS: Array<{ key: MatchTabKey; label: string; icon: typeof Activity }> = [
  { key: 'feed', label: 'Feed', icon: Activity },
  { key: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { key: 'predict', label: 'Predict', icon: Award },
  { key: 'leaderboard', label: 'Ranks', icon: Trophy },
  { key: 'chat', label: 'Chat', icon: MessageSquare },
  { key: 'ask', label: 'Ask AI', icon: Bot },
  { key: 'summary', label: 'Summary', icon: FileText },
];

export function MatchCentrePage({
  matchId,
  token,
  user,
  onNavigate,
  offlineFallback = null,
  onScorecardSynced,
  pushSlot,
  voiceSlot,
}: MatchCentrePageProps) {
  const {
    scorecard,
    balls,
    chatMessages,
    leaderboard,
    summaries,
    connectionState,
    lastSeq,
    lastSyncedAt,
    loading,
    error,
    refreshAll,
    appendLocalChatIfMissing,
  } = useMatchRealtime(matchId);

  const [activeTab, setActiveTab] = useState<MatchTabKey>('feed');
  const [idbFallback, setIdbFallback] = useState<CachedScorecardEntry | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastSavedKeyRef = useRef<string>('');
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadCachedScorecard(matchId).then((cached) => {
      if (!cancelled) {
        setIdbFallback(cached);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  useEffect(() => {
    if (!scorecard) return;
    const cacheKey = `${matchId}:${lastSeq}:${scorecard.match.cycleNumber}:${scorecard.match.status}`;
    if (lastSavedKeyRef.current === cacheKey) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    const latestSnapshot: FullMatchScorecard = {
      ...scorecard,
      recentBalls: balls.slice(-50),
    };
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      lastSavedKeyRef.current = cacheKey;
      void saveCachedScorecard(matchId, latestSnapshot);
      onScorecardSynced?.(latestSnapshot);
    }, 120);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [matchId, scorecard, balls, lastSeq, onScorecardSynced]);

  const resolvedFallback = offlineFallback ?? idbFallback;
  const activeScorecard = scorecard ?? resolvedFallback?.scorecard ?? null;
  const isShowingCachedOffline = scorecard === null && resolvedFallback !== null;
  const effectiveSyncedAt = scorecard ? lastSyncedAt : (resolvedFallback?.lastSyncedAt ?? null);
  const displayBalls = scorecard ? balls : (resolvedFallback?.scorecard.recentBalls ?? []);
  const isOffline = connectionState === 'offline' || isShowingCachedOffline;

  const handleTabKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    if (nextTab) {
      setActiveTab(nextTab.key);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  if (loading && !activeScorecard) {
    return (
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        <div className="h-52 animate-pulse rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="h-12 animate-pulse rounded-xl bg-white dark:bg-slate-900" />
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </main>
    );
  }

  if (error && !activeScorecard) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div className="rounded-2xl border border-rose-500/40 bg-white p-6 text-center dark:bg-slate-900">
          <WifiOff className="mx-auto h-10 w-10 text-rose-500" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
            Unable to Load Match
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{error}</p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Back to Matches
            </button>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!activeScorecard) {
    return null;
  }

  const { match, innings } = activeScorecard;
  const activeInningsCard =
    innings.find((i) => i.inningsNumber === match.currentInnings) ?? innings[innings.length - 1];

  // Build over-by-over run bars from persisted balls in current cycle
  const overBuckets = new Map<number, number>();
  for (const b of displayBalls) {
    if (b.cycleNumber === match.cycleNumber && b.innings === match.currentInnings) {
      overBuckets.set(b.over, (overBuckets.get(b.over) ?? 0) + b.runs);
    }
  }
  const overEntries = Array.from(overBuckets.entries()).sort((a, b) => a[0] - b[0]);
  const maxOverRuns = Math.max(12, ...overEntries.map((e) => e[1]));

  return (
    <main className="mx-auto max-w-6xl space-y-5 overflow-x-hidden px-4 py-5 sm:py-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1e2a3d] dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All Matches
        </button>

        <button
          type="button"
          onClick={() => void refreshAll()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700/60 dark:bg-[#182233] dark:text-slate-200 dark:hover:bg-[#202d42]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Sync Snapshot
        </button>
      </div>

      <ScoreboardHeader
        match={match}
        recentBalls={displayBalls}
        connectionState={connectionState}
        lastSeq={lastSeq}
        isCachedOffline={isShowingCachedOffline}
        lastSyncedAt={effectiveSyncedAt}
        pushSlot={pushSlot}
      />

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <span>{error}</span>
          <button type="button" onClick={() => void refreshAll()} className="font-bold underline">
            Retry
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <div
            role="tablist"
            aria-label="Match centre sections"
            className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95"
          >
            {TABS.map((tab, index) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  id={`tab-${tab.key}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`panel-${tab.key}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.key)}
                  onKeyDown={(e) => handleTabKeyDown(index, e)}
                  className={`inline-flex min-h-[42px] flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition focus-visible:outline-2 focus-visible:outline-emerald-500 sm:text-sm ${
                    selected
                      ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#223047] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div
            id={`panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`tab-${activeTab}`}
            tabIndex={0}
            className="focus-visible:outline-none"
          >
            {activeTab === 'feed' && <BallFeedPanel balls={displayBalls} />}
            {activeTab === 'scorecard' && (
              <InningsScorecardTables
                innings={innings}
                teamA={match.teamA}
                teamB={match.teamB}
                onOpenPlayer={(playerId) => onNavigate(`/players/${playerId}`)}
              />
            )}
            {activeTab === 'predict' && (
              <PredictionsPanel
                match={match}
                token={token}
                user={user}
                isOffline={isOffline}
                onRequireAuth={() => onNavigate('/login')}
                onPredictionUpdated={() => void refreshAll()}
              />
            )}
            {activeTab === 'leaderboard' && (
              <LeaderboardPanel
                leaderboard={leaderboard}
                currentUserId={user?.id ?? null}
                loading={loading}
              />
            )}
            {activeTab === 'chat' && (
              <ChatPanel
                matchId={match.id}
                messages={chatMessages}
                token={token}
                currentUserId={user?.id ?? null}
                isOffline={isOffline}
                onRequireAuth={() => onNavigate('/login')}
                onMessageSent={appendLocalChatIfMissing}
              />
            )}
            {activeTab === 'ask' && (
              <AskMatchPanel
                matchId={match.id}
                token={token}
                isOffline={isOffline}
                onRequireAuth={() => onNavigate('/login')}
                voiceSlot={voiceSlot}
              />
            )}
            {activeTab === 'summary' && (
              <MatchSummaryPanel
                innings={innings}
                summaries={summaries}
                teamA={match.teamA}
                teamB={match.teamB}
                onOpenPlayer={(playerId) => onNavigate(`/players/${playerId}`)}
              />
            )}
          </div>
        </div>

        {/* Match sidebar widgets */}
        <aside aria-label="Match snapshot sidebar" className="min-w-0 space-y-4 lg:col-span-4">
          {activeInningsCard && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                At the Crease
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {activeInningsCard.battingCard
                  .filter((b) => b.isAtCrease && !b.isOut)
                  .map((b) => (
                    <button
                      key={b.playerId}
                      type="button"
                      onClick={() => onNavigate(`/players/${b.playerId}`)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-emerald-500/50 dark:border-slate-700/55 dark:bg-[#121b28]"
                    >
                      <span className="font-bold text-slate-900 hover:underline dark:text-white">
                        {b.name}
                        {b.isOnStrike ? ' *' : ''}
                      </span>
                      <span className="tabular-nums font-extrabold text-emerald-700 dark:text-emerald-300">
                        {b.runs} ({b.balls}) • SR {b.strikeRate.toFixed(0)}
                      </span>
                    </button>
                  ))}
                {activeInningsCard.bowlingCard
                  .filter((bw) => bw.isCurrentBowler)
                  .map((bw) => (
                    <button
                      key={bw.playerId}
                      type="button"
                      onClick={() => onNavigate(`/players/${bw.playerId}`)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-sky-500/50 dark:border-slate-700/55 dark:bg-[#121b28]"
                    >
                      <span className="font-bold text-sky-700 hover:underline dark:text-sky-300">
                        {bw.name} (Bowl)
                      </span>
                      <span className="tabular-nums text-slate-700 dark:text-slate-200">
                        {bw.overs}-{bw.runsConceded}-{bw.wickets} (Ec {bw.economy.toFixed(1)})
                      </span>
                    </button>
                  ))}
              </div>
            </section>
          )}

          <section className="min-h-[154px] rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
              <BarChart3 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Over-by-Over Runs (Inn {match.currentInnings})
            </h2>
            {overEntries.length === 0 ? (
              <div className="mt-3 flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-700/55 dark:bg-[#121b28] dark:text-slate-400">
                Over bars appear as deliveries complete.
              </div>
            ) : (
              <svg
                role="img"
                aria-label="Runs scored per over"
                viewBox={`0 0 ${Math.max(220, overEntries.length * 42)} 96`}
                className="mt-3 h-24 w-full"
              >
                {overEntries.map(([overNum, runs], idx) => {
                  const barHeight = Math.max(6, Math.round((runs / maxOverRuns) * 58));
                  const x = idx * 40 + 12;
                  const y = 72 - barHeight;
                  return (
                    <g key={overNum}>
                      <rect
                        x={x}
                        y={y}
                        width={22}
                        height={barHeight}
                        rx={4}
                        className="fill-emerald-500"
                      />
                      <text
                        x={x + 11}
                        y={y - 4}
                        textAnchor="middle"
                        className="fill-slate-600 text-[9px] font-bold dark:fill-slate-300"
                      >
                        {runs}
                      </text>
                      <text
                        x={x + 11}
                        y={88}
                        textAnchor="middle"
                        className="fill-slate-400 text-[8px]"
                      >
                        Ov{overNum}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Top Prediction Leaders
            </h2>
            {leaderboard.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Predictions settle automatically at the end of every over.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {leaderboard.slice(0, 3).map((row) => (
                  <div
                    key={row.userId}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-[#121b28]"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      #{row.rank} {row.name}
                    </span>
                    <span className="tabular-nums font-extrabold text-emerald-700 dark:text-emerald-300">
                      {row.points} pts
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
