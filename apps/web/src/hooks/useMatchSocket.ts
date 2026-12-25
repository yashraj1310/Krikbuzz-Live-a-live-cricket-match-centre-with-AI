import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BallWireEvent,
  ChatMessageDto,
  InningsSummaryDto,
  LeaderboardRowDto,
} from '@krikbuzz/shared';
import { api, getWsBaseUrl } from '../lib/api';
import type { FullMatchScorecard } from '../lib/types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

type IncomingWsFrame =
  | BallWireEvent
  | { type: 'snapshot' }
  | {
      type: 'commentary_update';
      seq: number;
      commentary: string | null;
      commentaryStatus: BallWireEvent['commentaryStatus'];
    }
  | ({ type: 'chat' } & ChatMessageDto)
  | { type: 'leaderboard_update'; leaderboard: LeaderboardRowDto[] }
  | ({ type: 'innings_summary' } & InningsSummaryDto)
  | { type: 'pong' };

export interface UseMatchRealtimeResult {
  scorecard: FullMatchScorecard | null;
  balls: BallWireEvent[];
  chatMessages: ChatMessageDto[];
  leaderboard: LeaderboardRowDto[];
  summaries: InningsSummaryDto[];
  connectionState: ConnectionState;
  lastSeq: number;
  lastSyncedAt: string | null;
  loading: boolean;
  error: string | null;
  refreshAll: () => Promise<void>;
  setLeaderboard: React.Dispatch<React.SetStateAction<LeaderboardRowDto[]>>;
  appendLocalChatIfMissing: (msg: ChatMessageDto) => void;
}

export function useMatchRealtime(matchId: string): UseMatchRealtimeResult {
  const [scorecard, setScorecard] = useState<FullMatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallWireEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageDto[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRowDto[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryDto[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting',
  );
  const [lastSeq, setLastSeq] = useState<number>(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const lastSeqRef = useRef<number>(0);
  const cycleRef = useRef<number>(1);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const scorecardTimerRef = useRef<number | null>(null);
  const attemptRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const hydrateSeqRef = useRef<number>(0);

  const hydrateFromServer = useCallback(async () => {
    const reqId = ++hydrateSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [sc, lb, chatRes, sumRes] = await Promise.all([
        api.getMatchScorecard(matchId),
        api.getLeaderboard(matchId),
        api.getChat(matchId, 50),
        api.getSummaries(matchId),
      ]);

      if (unmountedRef.current || reqId !== hydrateSeqRef.current) return;

      setScorecard(sc);
      setBalls(sc.recentBalls);
      setLeaderboard(lb.leaderboard);
      setChatMessages(chatRes.messages);
      setSummaries(sumRes.summaries);

      const maxSeq = sc.recentBalls.reduce((max, b) => Math.max(max, b.seq), sc.match.lastSeq);
      lastSeqRef.current = Math.max(lastSeqRef.current, maxSeq);
      cycleRef.current = sc.match.cycleNumber;
      setLastSeq(lastSeqRef.current);
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      if (unmountedRef.current || reqId !== hydrateSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load match data');
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionState('offline');
      }
    } finally {
      if (!unmountedRef.current && reqId === hydrateSeqRef.current) {
        setLoading(false);
      }
    }
  }, [matchId]);

  const appendLocalChatIfMissing = useCallback((msg: ChatMessageDto) => {
    setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    let effectCancelled = false;

    const detachSocket = (sock: WebSocket | null) => {
      if (!sock) return;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onclose = null;
      sock.onerror = null;
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close();
      }
    };

    const clearTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (scorecardTimerRef.current !== null) {
        window.clearTimeout(scorecardTimerRef.current);
        scorecardTimerRef.current = null;
      }
    };

    const scheduleScorecardSync = () => {
      if (effectCancelled) return;
      if (scorecardTimerRef.current !== null) {
        window.clearTimeout(scorecardTimerRef.current);
      }
      const syncMatchId = matchId;
      scorecardTimerRef.current = window.setTimeout(() => {
        scorecardTimerRef.current = null;
        void api
          .getMatchScorecard(syncMatchId)
          .then((fresh) => {
            if (!effectCancelled && fresh.match.id === syncMatchId) {
              setScorecard(fresh);
            }
          })
          .catch(() => {
            // Keep optimistic live scoreboard even if HTTP refresh briefly lags
          });
      }, 180);
    };

    const connectSocket = () => {
      if (effectCancelled) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      if (wsRef.current) {
        const stale = wsRef.current;
        wsRef.current = null;
        detachSocket(stale);
      }

      const isReconnect = attemptRef.current > 0;
      setConnectionState(isReconnect ? 'reconnecting' : 'connecting');

      const sinceParam = lastSeqRef.current > 0 ? `&since=${lastSeqRef.current}` : '';
      const ws = new WebSocket(
        `${getWsBaseUrl()}/ws?matchId=${encodeURIComponent(matchId)}${sinceParam}`,
      );
      wsRef.current = ws;

      ws.onopen = () => {
        if (effectCancelled || ws !== wsRef.current) {
          detachSocket(ws);
          return;
        }
        attemptRef.current = 0;
        setConnectionState('live');
        setLastSyncedAt(new Date().toISOString());

        if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (!effectCancelled && ws === wsRef.current && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20_000);
      };

      ws.onmessage = (event) => {
        if (effectCancelled || ws !== wsRef.current) return;
        let frame: IncomingWsFrame;
        try {
          frame = JSON.parse(String(event.data)) as IncomingWsFrame;
        } catch {
          return;
        }

        if (frame.type === 'ball') {
          if (frame.seq <= lastSeqRef.current) {
            return; // Client-side monotonic deduplication guard
          }
          lastSeqRef.current = frame.seq;
          setLastSeq(frame.seq);
          setLastSyncedAt(new Date().toISOString());

          const cycleChanged = frame.cycleNumber !== cycleRef.current;
          if (cycleChanged) {
            cycleRef.current = frame.cycleNumber;
            setSummaries([]);
          }

          setBalls((prev) => {
            if (prev.some((b) => b.seq === frame.seq)) return prev;
            const base = cycleChanged
              ? prev.filter((b) => b.cycleNumber === frame.cycleNumber)
              : prev;
            return [...base, frame].slice(-120);
          });

          setScorecard((prev) => {
            if (!prev) return prev;
            const currentSb = prev.match.scoreboard;
            return {
              ...prev,
              match: {
                ...prev.match,
                cycleNumber: frame.cycleNumber,
                currentInnings: frame.innings,
                currentOver: frame.over,
                lastSeq: frame.seq,
                scoreboard: currentSb
                  ? {
                      ...currentSb,
                      innings: frame.innings,
                      runs: frame.score,
                      wickets: frame.wickets,
                      overs: frame.overs,
                      runRate: frame.runRate,
                      bowlerName: frame.bowlerName,
                    }
                  : currentSb,
              },
            };
          });

          // Coalesce full scorecard refreshes so burst replays execute at most 1 HTTP call
          scheduleScorecardSync();
          return;
        }

        if (frame.type === 'commentary_update') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === frame.seq
                ? {
                    ...b,
                    commentary: frame.commentary,
                    commentaryStatus: frame.commentaryStatus,
                  }
                : b,
            ),
          );
          return;
        }

        if (frame.type === 'chat') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === frame.id)) return prev;
            return [...prev, frame].slice(-100);
          });
          return;
        }

        if (frame.type === 'leaderboard_update') {
          setLeaderboard(frame.leaderboard);
          return;
        }

        if (frame.type === 'innings_summary') {
          setSummaries((prev) => {
            const filtered = prev.filter(
              (s) =>
                !(s.cycleNumber === frame.cycleNumber && s.inningsNumber === frame.inningsNumber),
            );
            return [...filtered, frame].sort((a, b) => a.inningsNumber - b.inningsNumber);
          });
        }
      };

      const scheduleReconnect = () => {
        if (effectCancelled || ws !== wsRef.current) return;
        wsRef.current = null;
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setConnectionState('offline');
          return;
        }
        setConnectionState('reconnecting');
        attemptRef.current += 1;
        const baseDelay = Math.min(5000, 600 * Math.pow(1.6, attemptRef.current - 1));
        const jitterMs = Math.floor(Math.random() * 350);
        const delayMs = baseDelay + jitterMs;
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          connectSocket();
        }, delayMs);
      };

      ws.onclose = scheduleReconnect;
      ws.onerror = () => {
        if (effectCancelled || ws !== wsRef.current) return;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };
    };

    const handleOnline = () => {
      void hydrateFromServer().then(() => {
        if (!effectCancelled) {
          connectSocket();
        }
      });
    };

    const handleOffline = () => {
      clearTimers();
      if (wsRef.current) {
        const stale = wsRef.current;
        wsRef.current = null;
        detachSocket(stale);
      }
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void hydrateFromServer().then(() => {
      if (!effectCancelled) {
        connectSocket();
      }
    });

    return () => {
      effectCancelled = true;
      unmountedRef.current = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearTimers();
      if (wsRef.current) {
        const stale = wsRef.current;
        wsRef.current = null;
        detachSocket(stale);
      }
    };
  }, [matchId, hydrateFromServer]);

  return {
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
    refreshAll: hydrateFromServer,
    setLeaderboard,
    appendLocalChatIfMissing,
  };
}
