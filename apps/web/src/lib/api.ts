import type {
  AiConversationDto,
  AskResponseDto,
  AuthResponse,
  BallWireEvent,
  ChatMessageDto,
  CreatePredictionInput,
  DeliveryInput,
  InningsSummaryDto,
  LeaderboardRowDto,
  MatchFormat,
  PlayerComparisonDto,
  PlayerListItemDto,
  PlayerProfileDto,
  PlayerRole,
  PublicUser,
  PushPublicKeyDto,
  PushSubscriptionInput,
  SecurityAuditLogDto,
  UserActivityDto,
  UserPredictionDto,
  UserSessionDto,
} from '@krikbuzz/shared';
import type {
  AccountExportDto,
  AdminStatusDto,
  AuthProfileMeta,
  FullMatchScorecard,
  MatchSummary,
  ModerationLogRow,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured && configured.trim().length > 0 && !import.meta.env.DEV) {
    return configured.replace(/\/+$/, '');
  }
  return '';
}

export function getWsBaseUrl(): string {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  if (configured && configured.trim().length > 0 && !import.meta.env.DEV) {
    return configured.replace(/\/+$/, '');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });

  if (!res.ok) {
    const retryAfterRaw = res.headers.get('retry-after');
    const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;
    let errBody: { error?: string; code?: string } = {};
    try {
      errBody = (await res.json()) as { error?: string; code?: string };
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiError(
      res.status,
      errBody.code ?? `HTTP_${res.status}`,
      errBody.error ?? `Request failed (${res.status})`,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
    );
  }

  return (await res.json()) as T;
}

export const api = {
  signup(body: { email: string; password: string; name: string }): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  login(body: { email: string; password: string }): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  me(token: string): Promise<{ user: PublicUser; authProfile?: AuthProfileMeta }> {
    return requestJson<{ user: PublicUser; authProfile?: AuthProfileMeta }>('/api/auth/me', {
      token,
    });
  },

  getMyActivity(token: string): Promise<UserActivityDto> {
    return requestJson<UserActivityDto>('/api/auth/activity', { token });
  },

  refresh(): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/api/auth/refresh', {
      method: 'POST',
    });
  },

  logout(token?: string | null): Promise<{ loggedOut: boolean }> {
    return requestJson<{ loggedOut: boolean }>('/api/auth/logout', {
      method: 'POST',
      token,
    });
  },

  logoutAll(token: string): Promise<{ revokedCount: number }> {
    return requestJson<{ revokedCount: number }>('/api/auth/logout-all', {
      method: 'POST',
      token,
    });
  },

  getSessions(token: string): Promise<{ sessions: UserSessionDto[] }> {
    return requestJson<{ sessions: UserSessionDto[] }>('/api/auth/sessions', { token });
  },

  revokeSession(sessionId: string, token: string): Promise<{ revoked: boolean }> {
    return requestJson<{ revoked: boolean }>(
      `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE', token },
    );
  },

  getGoogleOAuthStatus(): Promise<{ enabled: boolean; redirectUri: string }> {
    return requestJson<{ enabled: boolean; redirectUri: string }>('/api/auth/google/status');
  },

  exportMyData(token: string): Promise<AccountExportDto> {
    return requestJson<AccountExportDto>('/api/auth/export', { token });
  },

  deleteAccount(
    body: { confirm: 'DELETE'; password?: string },
    token: string,
  ): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify(body),
      token,
    });
  },

  listMatches(): Promise<{ matches: MatchSummary[] }> {
    return requestJson<{ matches: MatchSummary[] }>('/api/matches');
  },

  getMatchScorecard(matchId: string): Promise<FullMatchScorecard> {
    return requestJson<FullMatchScorecard>(`/api/matches/${encodeURIComponent(matchId)}`);
  },

  getBallsSince(matchId: string, since: number): Promise<{ balls: BallWireEvent[] }> {
    return requestJson<{ balls: BallWireEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`,
    );
  },

  submitPrediction(
    matchId: string,
    body: CreatePredictionInput,
    token: string,
  ): Promise<{ prediction: UserPredictionDto }> {
    return requestJson<{ prediction: UserPredictionDto }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: 'POST', body: JSON.stringify(body), token },
    );
  },

  getMyPredictions(matchId: string, token: string): Promise<{ predictions: UserPredictionDto[] }> {
    return requestJson<{ predictions: UserPredictionDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { token },
    );
  },

  getLeaderboard(matchId: string): Promise<{ leaderboard: LeaderboardRowDto[] }> {
    return requestJson<{ leaderboard: LeaderboardRowDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    );
  },

  getChat(matchId: string, limit = 50): Promise<{ messages: ChatMessageDto[] }> {
    return requestJson<{ messages: ChatMessageDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`,
    );
  },

  postChat(matchId: string, text: string, token: string): Promise<{ message: ChatMessageDto }> {
    return requestJson<{ message: ChatMessageDto }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: 'POST', body: JSON.stringify({ text }), token },
    );
  },

  askMatch(
    matchId: string,
    question: string,
    token: string,
    conversationId?: string,
  ): Promise<AskResponseDto> {
    return requestJson<AskResponseDto>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question, ...(conversationId ? { conversationId } : {}) }),
      token,
    });
  },

  async askMatchStream(
    matchId: string,
    question: string,
    token: string,
    conversationId: string | undefined,
    onDelta: (partialText: string) => void,
  ): Promise<AskResponseDto> {
    const res = await fetch(
      `${getApiBaseUrl()}/api/matches/${encodeURIComponent(matchId)}/ask/stream`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ question, ...(conversationId ? { conversationId } : {}) }),
      },
    );

    if (!res.ok) {
      let errBody: { error?: string; code?: string } = {};
      try {
        errBody = (await res.json()) as { error?: string; code?: string };
      } catch {
        // Ignore parse failure
      }
      throw new ApiError(
        res.status,
        errBody.code ?? `HTTP_${res.status}`,
        errBody.error ?? `Request failed (${res.status})`,
      );
    }

    if (!res.body) {
      return api.askMatch(matchId, question, token, conversationId);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let finalPayload: AskResponseDto | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const line = frame.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        const event = JSON.parse(jsonStr) as
          { type: 'chunk'; delta: string } | ({ type: 'done' } & AskResponseDto);
        if (event.type === 'chunk') {
          accumulated += event.delta;
          onDelta(accumulated);
        } else if (event.type === 'done') {
          finalPayload = {
            answer: event.answer,
            grounded: event.grounded,
            status: event.status,
            refused: event.refused,
            conversationId: event.conversationId,
          };
        }
      }
    }

    if (!finalPayload) {
      throw new ApiError(500, 'STREAM_INCOMPLETE', 'AI response stream ended unexpectedly');
    }
    return finalPayload;
  },

  getAskConversations(
    matchId: string,
    token: string,
  ): Promise<{ conversations: AiConversationDto[] }> {
    return requestJson<{ conversations: AiConversationDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask/conversations`,
      { token },
    );
  },

  deleteAskConversation(
    matchId: string,
    conversationId: string,
    token: string,
  ): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE', token },
    );
  },

  searchPlayers(params: {
    q?: string;
    teamId?: string;
    role?: PlayerRole;
    format?: MatchFormat;
    sort?: 'runs' | 'wickets' | 'strike_rate' | 'economy' | 'name';
    page?: number;
    limit?: number;
  }): Promise<{ players: PlayerListItemDto[]; total: number; page: number; limit: number }> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.teamId) qs.set('teamId', params.teamId);
    if (params.role) qs.set('role', params.role);
    if (params.format) qs.set('format', params.format);
    if (params.sort) qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const qString = qs.toString();
    return requestJson<{
      players: PlayerListItemDto[];
      total: number;
      page: number;
      limit: number;
    }>(`/api/players${qString ? `?${qString}` : ''}`);
  },

  getPlayerProfile(playerId: string): Promise<{ player: PlayerProfileDto }> {
    return requestJson<{ player: PlayerProfileDto }>(
      `/api/players/${encodeURIComponent(playerId)}`,
    );
  },

  comparePlayers(
    ids: readonly string[],
    options?: { matchId?: string; format?: MatchFormat },
  ): Promise<PlayerComparisonDto> {
    const qs = new URLSearchParams({ ids: ids.join(',') });
    if (options?.matchId) qs.set('matchId', options.matchId);
    if (options?.format) qs.set('format', options.format);
    return requestJson<PlayerComparisonDto>(`/api/players/compare?${qs.toString()}`);
  },

  getSummaries(matchId: string): Promise<{ summaries: InningsSummaryDto[] }> {
    return requestJson<{ summaries: InningsSummaryDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`,
    );
  },

  simulateBall(
    matchId: string,
    body: DeliveryInput | Record<string, never>,
    token: string,
  ): Promise<{ ball: BallWireEvent; match: MatchSummary }> {
    return requestJson<{ ball: BallWireEvent; match: MatchSummary }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', body: JSON.stringify(body), token },
    );
  },

  createAdminMatch(
    body: {
      id: string;
      title: string;
      format: MatchFormat;
      oversPerInnings?: number;
      teamAId: string;
      teamBId: string;
    },
    token: string,
  ): Promise<{ match: MatchSummary }> {
    return requestJson<{ match: MatchSummary }>('/api/admin/matches', {
      method: 'POST',
      body: JSON.stringify(body),
      token,
    });
  },

  getAdminStatus(token: string): Promise<AdminStatusDto> {
    return requestJson<AdminStatusDto>('/api/admin/status', { token });
  },

  getAdminModeration(token: string): Promise<{ records: ModerationLogRow[] }> {
    return requestJson<{ records: ModerationLogRow[] }>('/api/admin/moderation', { token });
  },

  getAdminAuditLogs(token: string): Promise<{ logs: SecurityAuditLogDto[] }> {
    return requestJson<{ logs: SecurityAuditLogDto[] }>('/api/admin/audit-logs', { token });
  },

  getVapidPublicKey(): Promise<PushPublicKeyDto> {
    return requestJson<PushPublicKeyDto>('/api/push/vapid-public-key');
  },

  subscribePush(
    body: PushSubscriptionInput,
    token: string,
  ): Promise<{ subscribed: boolean; matchId: string; endpoint: string }> {
    return requestJson<{ subscribed: boolean; matchId: string; endpoint: string }>(
      '/api/push/subscribe',
      { method: 'POST', body: JSON.stringify(body), token },
    );
  },

  unsubscribePush(endpoint: string, token: string): Promise<{ unsubscribed: boolean }> {
    return requestJson<{ unsubscribed: boolean }>('/api/push/subscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
      token,
    });
  },
};
