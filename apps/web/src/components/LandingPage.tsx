import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Bell,
  Bot,
  GitCompareArrows,
  MessageSquare,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  WifiOff,
} from 'lucide-react';
import type { PlayerListItemDto, PublicUser, UserActivityDto } from '@krikbuzz/shared';
import { api } from '../lib/api';
import { listCachedScorecards } from '../lib/offlineCache';
import type { MatchSummary } from '../lib/types';
import { PlayerVisual } from './PlayerVisual';
import { StadiumHero } from './StadiumHero';

interface LandingPageProps {
  token: string | null;
  user: PublicUser | null;
  onSelectMatch: (matchId: string) => void;
  onOpenPlayers: () => void;
  onOpenPlayer: (playerId: string) => void;
  onOpenCompare: () => void;
  onOpenAccount: () => void;
  onOpenAdmin: () => void;
  onRequireAuth: () => void;
}

const FOLLOWED_TEAMS = [
  { id: '', label: 'All Teams' },
  { id: 'ind', label: 'India (IND)' },
  { id: 'aus', label: 'Australia (AUS)' },
  { id: 'eng', label: 'England (ENG)' },
  { id: 'sa', label: 'South Africa (SA)' },
] as const;

function MatchCard({ match, onSelect }: { match: MatchSummary; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(match.id)}
      className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-500/60 hover:shadow-md focus-visible:outline-2 focus-visible:outline-emerald-500 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-slate-700 uppercase dark:bg-slate-800 dark:text-slate-200">
              {match.format} • {match.oversPerInnings} Ov
            </span>
            {match.isContinuousDemo ? (
              <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-amber-800 uppercase dark:text-amber-300">
                SIMULATED DEMO • Cycle #{match.cycleNumber}
              </span>
            ) : (
              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-sky-800 uppercase dark:text-sky-300">
                CUSTOM FIXTURE
              </span>
            )}
          </div>
          <h3 className="mt-2 truncate text-base font-extrabold text-slate-900 group-hover:text-emerald-700 dark:text-white dark:group-hover:text-emerald-300">
            {match.title}
          </h3>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase ${
            match.status === 'live'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : match.status === 'completed'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <Activity className="h-3 w-3" aria-hidden="true" />
          {match.status}
        </span>
      </div>

      {match.scoreboard ? (
        <div className="mt-4 flex items-end justify-between border-t border-slate-100 pt-3.5 dark:border-slate-800">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Inn {match.scoreboard.innings} • {match.scoreboard.battingTeamShortName} vs{' '}
              {match.scoreboard.bowlingTeamShortName}
            </p>
            <p className="tabular-nums mt-0.5 text-2xl font-black text-slate-900 dark:text-white">
              {match.scoreboard.runs}/{match.scoreboard.wickets}{' '}
              <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                ({match.scoreboard.overs}/{match.oversPerInnings} ov)
              </span>
            </p>
          </div>

          <div className="text-right text-xs">
            <p className="tabular-nums font-bold text-slate-700 dark:text-slate-300">
              CRR {match.scoreboard.runRate.toFixed(2)}
            </p>
            {match.resultText ? (
              <p className="mt-0.5 flex items-center justify-end gap-1 font-semibold text-amber-700 dark:text-amber-300">
                <Trophy className="h-3 w-3" aria-hidden="true" />
                {match.resultText}
              </p>
            ) : (
              <p className="mt-0.5 inline-flex items-center gap-1 font-extrabold text-emerald-700 dark:text-emerald-400">
                Open Match Centre <ArrowRight className="h-3 w-3" />
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs font-semibold text-emerald-700 dark:border-slate-800 dark:text-emerald-400">
          Open match analytics →
        </p>
      )}
    </button>
  );
}

export function LandingPage({
  token,
  user,
  onSelectMatch,
  onOpenPlayers,
  onOpenPlayer,
  onOpenCompare,
  onOpenAccount,
  onOpenAdmin,
  onRequireAuth,
}: LandingPageProps) {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [topBatters, setTopBatters] = useState<PlayerListItemDto[]>([]);
  const [topBowlers, setTopBowlers] = useState<PlayerListItemDto[]>([]);
  const [activity, setActivity] = useState<UserActivityDto | null>(null);
  const [followedTeam, setFollowedTeam] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cachedOfflineNotice, setCachedOfflineNotice] = useState<string | null>(null);
  const matchReqSeqRef = useRef(0);
  const spotlightReqSeqRef = useRef(0);

  useEffect(() => {
    if (!user) {
      setFollowedTeam('');
      return;
    }
    try {
      const saved = localStorage.getItem(`krikbuzz_pref_team_${user.id}`) ?? '';
      setFollowedTeam(saved);
    } catch {
      setFollowedTeam('');
    }
  }, [user]);

  const handleSelectTeamPref = (teamId: string) => {
    setFollowedTeam(teamId);
    if (!user) return;
    try {
      localStorage.setItem(`krikbuzz_pref_team_${user.id}`, teamId);
    } catch {
      // Ignore storage quota errors
    }
  };

  useEffect(() => {
    if (!token || !user) {
      setActivity(null);
      return;
    }
    let cancelled = false;
    void api
      .getMyActivity(token)
      .then((res) => {
        if (!cancelled) setActivity(res);
      })
      .catch(() => {
        if (!cancelled) setActivity(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, user]);

  const loadMatches = useCallback(async (opts?: { silent?: boolean }) => {
    const reqId = ++matchReqSeqRef.current;
    const isSilent = Boolean(opts?.silent);
    if (!isSilent) {
      setLoading(true);
      setError(null);
      setCachedOfflineNotice(null);
    }

    try {
      const matchRes = await api.listMatches();
      if (reqId !== matchReqSeqRef.current) return;
      setMatches(matchRes.matches);
      setLastSyncedAt(new Date().toISOString());
      setCachedOfflineNotice(null);
      setError(null);
    } catch (err) {
      if (reqId !== matchReqSeqRef.current) return;
      const cached = await listCachedScorecards();
      if (reqId !== matchReqSeqRef.current) return;
      if (cached.length > 0) {
        setMatches(cached.map((entry) => entry.scorecard.match));
        const latestSync = cached
          .map((c) => c.lastSyncedAt)
          .sort()
          .pop();
        setLastSyncedAt(latestSync ?? null);
        setCachedOfflineNotice(
          latestSync
            ? `Offline mode — Showing cached fixtures synced at ${new Date(latestSync).toLocaleTimeString()}.`
            : 'Offline mode — Showing cached fixtures from device storage.',
        );
      } else if (!isSilent) {
        setError(err instanceof Error ? err.message : 'Unable to fetch dashboard data');
      }
    } finally {
      if (reqId === matchReqSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const loadSpotlightPlayers = useCallback(async (teamFilter: string) => {
    const reqId = ++spotlightReqSeqRef.current;
    try {
      const [batRes, bowlRes] = await Promise.all([
        api
          .searchPlayers({
            sort: 'runs',
            limit: 4,
            ...(teamFilter ? { teamId: teamFilter } : {}),
          })
          .catch(() => ({ players: [], total: 0 })),
        api
          .searchPlayers({
            sort: 'wickets',
            limit: 4,
            ...(teamFilter ? { teamId: teamFilter } : {}),
          })
          .catch(() => ({ players: [], total: 0 })),
      ]);
      if (reqId !== spotlightReqSeqRef.current) return;
      setTopBatters(batRes.players);
      setTopBowlers(bowlRes.players);
    } catch {
      // Keep existing spotlight stable if offline
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    await Promise.all([loadMatches(), loadSpotlightPlayers(followedTeam)]);
  }, [followedTeam, loadMatches, loadSpotlightPlayers]);

  useEffect(() => {
    void loadMatches();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void loadMatches({ silent: true });
    }, 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [loadMatches]);

  useEffect(() => {
    void loadSpotlightPlayers(followedTeam);
  }, [followedTeam, loadSpotlightPlayers]);

  const demoMatch = matches.find((m) => m.isContinuousDemo) ?? null;
  const customMatches = matches.filter((m) => !m.isContinuousDemo);
  const liveCustomCount = customMatches.filter((m) => m.status === 'live').length;

  return (
    <div className="min-h-screen">
      {/* Horizontal Match Ticker Strip */}
      {matches.length > 0 && (
        <div
          aria-label="Quick match ticker"
          className="border-b border-slate-200 bg-white/95 dark:border-slate-700/55 dark:bg-[#141e2e]/95"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-2 overflow-x-auto px-4 py-2 text-xs">
            <span className="shrink-0 rounded bg-slate-900 px-2 py-0.5 text-[10px] font-black tracking-wider text-white uppercase dark:bg-emerald-500 dark:text-slate-950">
              MATCHES
            </span>
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 font-semibold text-slate-800 transition hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-slate-700/55 dark:bg-[#1a2538] dark:text-slate-200 dark:hover:border-emerald-400/60"
              >
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                    m.isContinuousDemo
                      ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {m.isContinuousDemo ? 'DEMO' : m.status.toUpperCase()}
                </span>
                <span className="font-bold">
                  {m.teamA.shortName} vs {m.teamB.shortName}
                </span>
                {m.scoreboard && (
                  <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {m.scoreboard.battingTeamShortName} {m.scoreboard.runs}/{m.scoreboard.wickets} (
                    {m.scoreboard.overs})
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:py-8">
        {/* Welcome / Context Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
              {user ? `Welcome back, ${user.name}` : 'Main Match Dashboard'}
            </p>
            <h2 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              Cricket Control Centre
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastSyncedAt && (
              <span className="tabular-nums min-w-[122px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center text-xs font-semibold text-slate-600 dark:border-slate-700/60 dark:bg-[#182233] dark:text-slate-300">
                Updated {new Date(lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700/60 dark:bg-[#182233] dark:text-slate-200 dark:hover:bg-[#202d42]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <StadiumHero
          liveNonDemoCount={liveCustomCount}
          demoMatch={demoMatch}
          lastSyncedAt={lastSyncedAt}
          onOpenDemo={() => onSelectMatch(demoMatch?.id ?? 'demo')}
          onExplorePlayers={onOpenPlayers}
          onOpenCompare={onOpenCompare}
        />

        {/* Personal Signed-In Fan Hub OR Signed-Out Member Value Callout */}
        {user ? (
          <section
            aria-labelledby="personal-hub-heading"
            className="rounded-xl border border-emerald-500/35 bg-white p-5 shadow-sm dark:border-emerald-400/25 dark:bg-[#182233]/95"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-black tracking-wider text-white uppercase dark:bg-emerald-500 dark:text-slate-950">
                    {user.role.toUpperCase()}
                  </span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {user.email}
                  </span>
                </div>
                <h2
                  id="personal-hub-heading"
                  className="mt-1 text-lg font-black text-slate-900 dark:text-white"
                >
                  Your Personal Fan Hub
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Team Focus:
                </span>
                {FOLLOWED_TEAMS.map((t) => (
                  <button
                    key={t.id || 'all'}
                    type="button"
                    onClick={() => handleSelectTeamPref(t.id)}
                    aria-pressed={followedTeam === t.id}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      followedTeam === t.id
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    {t.id ? t.id.toUpperCase() : 'All'}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700/55 dark:bg-[#121b28]">
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase dark:text-slate-400">
                  <Trophy className="h-3.5 w-3.5 text-amber-500" />
                  My Prediction Score
                </span>
                <p className="tabular-nums mt-1 text-2xl font-black text-slate-900 dark:text-white">
                  {activity?.predictionStats.totalPoints ?? 0} pts
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activity?.predictionStats.exactHits ?? 0} exact •{' '}
                  {activity?.predictionStats.adjacentHits ?? 0} adjacent
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700/55 dark:bg-[#121b28]">
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase dark:text-slate-400">
                  <Award className="h-3.5 w-3.5 text-emerald-500" />
                  My Over Calls
                </span>
                <p className="tabular-nums mt-1 text-2xl font-black text-slate-900 dark:text-white">
                  {activity?.predictionStats.totalPredictions ?? 0}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activity?.predictionStats.settledCount ?? 0} settled across matches
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700/55 dark:bg-[#121b28]">
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase dark:text-slate-400">
                  <Bot className="h-3.5 w-3.5 text-sky-500" />
                  Saved AI Threads
                </span>
                <p className="tabular-nums mt-1 text-2xl font-black text-slate-900 dark:text-white">
                  {activity?.recentConversations.length ?? 0}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Multi-turn grounded Q&amp;A history
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700/55 dark:bg-[#121b28]">
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase dark:text-slate-400">
                  <Bell className="h-3.5 w-3.5 text-violet-500" />
                  Chat &amp; Security
                </span>
                <p className="tabular-nums mt-1 text-2xl font-black text-slate-900 dark:text-white">
                  {activity?.chatMessagesCount ?? 0}{' '}
                  <span className="text-xs font-semibold text-slate-500">msgs</span>
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activity?.activePushAlertsCount ?? 0} push alert •{' '}
                  {activity?.activeSessionsCount ?? 1} device(s)
                </p>
              </div>
            </div>

            {activity &&
              (activity.recentPredictions.length > 0 ||
                activity.recentConversations.length > 0) && (
                <div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2 dark:border-slate-800">
                  <div>
                    <h3 className="text-xs font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                      My Recent Predictions
                    </h3>
                    {activity.recentPredictions.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        No over predictions placed yet — jump into Demo Match to start scoring!
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1.5">
                        {activity.recentPredictions.map((pr) => (
                          <button
                            key={pr.id}
                            type="button"
                            onClick={() => onSelectMatch(pr.matchId)}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-950"
                          >
                            <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                              {pr.matchId.toUpperCase()} • Inn {pr.inningsNumber} Ov {pr.overNumber}{' '}
                              ({pr.bucket})
                            </span>
                            <span className="tabular-nums shrink-0 font-extrabold text-emerald-700 dark:text-emerald-400">
                              {pr.pointsAwarded !== null ? `+${pr.pointsAwarded} pts` : pr.status}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                      My Saved Ask AI Threads
                    </h3>
                    {activity.recentConversations.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Your Ask the Match Q&amp;A conversations save here automatically.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1.5">
                        {activity.recentConversations.map((cv) => (
                          <button
                            key={cv.id}
                            type="button"
                            onClick={() => onSelectMatch(cv.matchId)}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition hover:border-sky-500 dark:border-slate-800 dark:bg-slate-950"
                          >
                            <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                              {cv.title}
                            </span>
                            <span className="shrink-0 font-bold text-sky-700 dark:text-sky-400">
                              Open →
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
          </section>
        ) : (
          <section
            aria-label="Member features overview"
            className="flex flex-col items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center dark:border-slate-700/60 dark:bg-[#182233]/95"
          >
            <div className="space-y-1">
              <p className="text-xs font-extrabold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                Personal Account Features
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Sign in to save your Over Prediction Points, Fan Chat, Ask AI Threads &amp; Wicket
                Alerts
              </p>
              <p className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Trophy className="h-3.5 w-3.5 text-amber-500" />
                  10/3 pt Leaderboard
                </span>
                <span className="inline-flex items-center gap-1">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-500" />
                  Moderated Live Chat
                </span>
                <span className="inline-flex items-center gap-1">
                  <Bot className="h-3.5 w-3.5 text-sky-500" />
                  Saved AI Q&amp;A History
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
            >
              Sign In / Create Account <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>
        )}

        {cachedOfflineNotice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{cachedOfflineNotice}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-50 p-5 sm:flex-row sm:items-center dark:bg-rose-950/30"
          >
            <div className="flex items-center gap-3 text-sm text-rose-800 dark:text-rose-200">
              <WifiOff className="h-5 w-5 shrink-0 text-rose-500" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
            >
              Retry
            </button>
          </div>
        )}

        {/* Quick Navigation Workspace Grid */}
        <section
          aria-label="Quick navigation modules"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <button
            type="button"
            onClick={() => onSelectMatch(demoMatch?.id ?? 'demo')}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
          >
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-amber-700 uppercase dark:text-amber-300">
                Real-Time Engine
              </p>
              <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                Demo Match Centre
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                WS replay, Predict, Chat &amp; Ask AI
              </p>
            </div>
            <Radio className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          </button>

          <button
            type="button"
            onClick={onOpenPlayers}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
          >
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                44 Verified Profiles
              </p>
              <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                Players &amp; Analytics
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Role &amp; format SQL stats
              </p>
            </div>
            <Users className="h-5 w-5 text-sky-600 dark:text-sky-400" />
          </button>

          <button
            type="button"
            onClick={onOpenCompare}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
          >
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-sky-700 uppercase dark:text-sky-400">
                Head-to-Head
              </p>
              <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                Compare Players
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Overall &amp; match-specific modes
              </p>
            </div>
            <GitCompareArrows className="h-5 w-5 text-violet-600 dark:text-violet-400" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!user) {
                onRequireAuth();
              } else if (user.role === 'admin') {
                onOpenAdmin();
              } else {
                onOpenAccount();
              }
            }}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
          >
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                {user ? (user.role === 'admin' ? 'Admin Access' : 'Security') : 'Fan Access'}
              </p>
              <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                {user
                  ? user.role === 'admin'
                    ? 'Admin Match Simulator'
                    : 'Sessions & Privacy'
                  : 'Sign In / Join'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {user
                  ? user.role === 'admin'
                    ? 'Create fixtures & inspect logs'
                    : 'Devices, export & safety'
                  : 'Unlock predictions, chat & AI'}
              </p>
            </div>
            {user?.role === 'admin' ? (
              <ShieldCheck className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            ) : (
              <Shield className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            )}
          </button>
        </section>

        {/* SECTION A: Live & Custom Matches (Strictly separated from Demo) */}
        <section aria-labelledby="custom-matches-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="custom-matches-heading"
                className="text-lg font-black tracking-tight text-slate-900 sm:text-xl dark:text-white"
              >
                Ongoing &amp; Custom Matches
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Admin-created fixtures and match archives strictly isolated from the demo engine.
              </p>
            </div>
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-extrabold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
              >
                + Create Match
              </button>
            )}
          </div>

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {[1, 2].map((s) => (
                <div
                  key={s}
                  className="h-40 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : customMatches.length === 0 ? (
            <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-slate-300 bg-white p-6 sm:flex-row sm:items-center dark:border-slate-700/60 dark:bg-[#182233]/80">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  No ongoing non-demo matches right now
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Real external fixtures are omitted unless configured; administrators can create
                  custom T5–ODI matches anytime, or you can open the Continuous Demo Match below.
                </p>
              </div>
              {demoMatch && (
                <button
                  type="button"
                  onClick={() => onSelectMatch(demoMatch.id)}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                >
                  Open Demo Match <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {customMatches.map((match) => (
                <MatchCard key={match.id} match={match} onSelect={onSelectMatch} />
              ))}
            </div>
          )}
        </section>

        {/* Always-Live Continuous Demo Match */}
        <section aria-labelledby="demo-match-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="demo-match-heading"
                className="flex items-center gap-2 text-lg font-black tracking-tight text-slate-900 sm:text-xl dark:text-white"
              >
                <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                Continuous Demo Match Experience
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Always-on simulated fixture (match ID: <code>demo</code>) with live ball-by-ball
                replay and automated commentary.
              </p>
            </div>
          </div>

          {demoMatch ? (
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-12">
                <MatchCard match={demoMatch} onSelect={onSelectMatch} />
              </div>
            </div>
          ) : (
            !loading && (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Demo match metadata unavailable. Check backend simulator status.
              </div>
            )
          )}
        </section>

        {/* Squad Leaders Spotlight */}
        {(topBatters.length > 0 || topBowlers.length > 0) && (
          <section aria-labelledby="players-spotlight-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  id="players-spotlight-heading"
                  className="text-lg font-black tracking-tight text-slate-900 sm:text-xl dark:text-white"
                >
                  Squad Statistical Leaders
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Calculated from recorded match deliveries across all formats.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenCompare}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-700 hover:underline dark:text-sky-400"
                >
                  Compare Tool <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenPlayers}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  All 44 Players <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {topBatters.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenPlayer(p.id)}
                  className="group flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-sm transition hover:border-emerald-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-emerald-400/50"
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
                    <p className="truncate text-sm font-extrabold text-slate-900 group-hover:text-emerald-700 dark:text-white dark:group-hover:text-emerald-400">
                      {p.name}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {p.teamShortName} • {p.role}
                    </p>
                    <p className="tabular-nums mt-1.5 text-xs font-black text-emerald-700 dark:text-emerald-400">
                      {p.totalRuns} runs{' '}
                      <span className="font-semibold text-slate-500 dark:text-slate-400">
                        • SR {p.strikeRate.toFixed(1)}
                      </span>
                    </p>
                  </div>
                </button>
              ))}

              {topBowlers
                .filter((bw) => bw.totalWickets > 0 && !topBatters.some((b) => b.id === bw.id))
                .slice(0, 4)
                .map((p) => (
                  <button
                    key={`bwl-${p.id}`}
                    type="button"
                    onClick={() => onOpenPlayer(p.id)}
                    className="group flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-sm transition hover:border-sky-500/60 dark:border-slate-700/60 dark:bg-[#182233]/95 dark:hover:border-sky-400/50"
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
                      <p className="truncate text-sm font-extrabold text-slate-900 group-hover:text-sky-700 dark:text-white dark:group-hover:text-sky-400">
                        {p.name}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {p.teamShortName} • {p.role}
                      </p>
                      <p className="tabular-nums mt-1.5 text-xs font-black text-sky-700 dark:text-sky-400">
                        {p.totalWickets} wkts{' '}
                        <span className="font-semibold text-slate-500 dark:text-slate-400">
                          • Ec {p.economy.toFixed(2)}
                        </span>
                      </p>
                    </div>
                  </button>
                ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
