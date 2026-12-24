import { z } from 'zod';
import {
  PREDICTION_BUCKETS,
  type MatchFormat,
  type PredictionBucket,
  type UserRole,
} from './constants.js';

export * from './constants.js';
export * from './cricket.js';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const signupSchema = z.object({
  email: emailSchema,
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createPredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(PREDICTION_BUCKETS),
});
export type CreatePredictionInput = z.infer<typeof createPredictionSchema>;

function stripUnsafeControlChars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if ((code >= 32 && code !== 127) || code === 9 || code === 10 || code === 13) {
      out += value[i] ?? '';
    }
  }
  return out.trim();
}

export const createChatMessageSchema = z.object({
  text: z
    .string()
    .transform((val) => stripUnsafeControlChars(val))
    .pipe(
      z
        .string()
        .min(1, 'Chat message cannot be empty')
        .max(500, 'Chat message cannot exceed 500 characters'),
    ),
});
export type CreateChatMessageInput = z.infer<typeof createChatMessageSchema>;

export const askQuestionSchema = z.object({
  question: z
    .string()
    .transform((val) => stripUnsafeControlChars(val))
    .pipe(
      z
        .string()
        .min(3, 'Question must be at least 3 characters')
        .max(300, 'Question cannot exceed 300 characters'),
    ),
  conversationId: z.uuid().optional(),
});
export type AskQuestionInput = z.infer<typeof askQuestionSchema>;

export interface AskResponseDto {
  answer: string;
  grounded: boolean;
  status: 'ok' | 'unavailable_quota';
  refused: boolean;
  conversationId?: string;
}

export interface InningsSummaryDto {
  id: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: 1 | 2;
  status: 'pending' | 'generated' | 'unavailable_quota' | 'failed';
  highlights: string[] | null;
  provider: string | null;
  model: string | null;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface LeaderboardRowDto {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  predictionsCount: number;
}

export interface ChatMessageDto {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface UserPredictionDto {
  id: string;
  matchId: string;
  cycleNumber: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'settled' | 'void';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number | null;
  outcome: 'exact' | 'adjacent' | 'miss' | 'void' | null;
  createdAt: string;
}

export const pushSubscriptionSchema = z.object({
  matchId: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'Invalid matchId format')
    .default('demo'),
  subscription: z.object({
    endpoint: z
      .string()
      .url('Push endpoint must be a valid URL')
      .max(2048)
      .refine((raw) => {
        try {
          return new URL(raw).protocol === 'https:';
        } catch {
          return false;
        }
      }, 'Push endpoint must use HTTPS'),
    keys: z.object({
      p256dh: z.string().min(16, 'Invalid p256dh key').max(512),
      auth: z.string().min(8, 'Invalid auth key').max(512),
    }),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({
  endpoint: z
    .string()
    .url('Push endpoint must be a valid URL')
    .max(2048)
    .refine((raw) => {
      try {
        return new URL(raw).protocol === 'https:';
      } catch {
        return false;
      }
    }, 'Push endpoint must use HTTPS'),
});
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;

export interface PushPublicKeyDto {
  enabled: boolean;
  publicKey: string | null;
}

export interface UserSessionDto {
  id: string;
  deviceLabel: string;
  ipAddress: string;
  isCurrent: boolean;
  expiresAt: string;
  revokedAt: string | null;
  lastSeenAt: string;
  createdAt: string;
}

export interface SecurityAuditLogDto {
  id: string;
  userId: string | null;
  eventType: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadataJson: Record<string, unknown> | null;
  createdAt: string;
}

export const PLAYER_ROLES = ['batter', 'bowler', 'allrounder', 'keeper'] as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];

export interface PlayerFormatStatsDto {
  format: string;
  matches: number;
  innings: number;
  runs: number;
  ballsFaced: number;
  highestScore: number;
  notOuts: number;
  average: number;
  strikeRate: number;
  fours: number;
  sixes: number;
  thirtiesPlus: number;
  fifties: number;
  wickets: number;
  oversBowled: string;
  runsConceded: number;
  bowlingAverage: number;
  economy: number;
  bestBowling: string;
}

export interface PlayerRecentInningsDto {
  matchId: string;
  matchTitle: string;
  format: string;
  cycleNumber: number;
  inningsNumber: number;
  runsScored: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissalText: string | null;
  oversBowled: string;
  runsConceded: number;
  wicketsTaken: number;
}

export interface PlayerListItemDto {
  id: string;
  name: string;
  teamId: string;
  teamName: string;
  teamShortName: string;
  teamColorHex: string;
  country: string;
  role: PlayerRole;
  battingOrder: number;
  jerseyNumber: number | null;
  battingStyle: string | null;
  bowlingStyle: string | null;
  matchesPlayed: number;
  totalRuns: number;
  strikeRate: number;
  highestScore: number;
  totalWickets: number;
  economy: number;
}

export interface PlayerProfileDto extends PlayerListItemDto {
  bioSummary: string | null;
  careerTotals: PlayerFormatStatsDto;
  formatBreakdown: PlayerFormatStatsDto[];
  recentInnings: PlayerRecentInningsDto[];
  milestones: string[];
  dataProvenanceNote: string;
}

export interface PlayerComparisonDto {
  players: PlayerProfileDto[];
  matchScope?: {
    matchId: string;
    matchTitle: string;
    format: MatchFormat;
    isContinuousDemo: boolean;
  } | null;
  formatFilter?: MatchFormat | null;
}

export interface AiMessageDto {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  grounded: boolean;
  refused: boolean;
  createdAt: string;
}

export interface AiConversationDto {
  id: string;
  matchId: string;
  title: string;
  updatedAt: string;
  messages: AiMessageDto[];
}

export interface UserActivityPredictionItem {
  id: string;
  matchId: string;
  matchTitle: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  bucket: PredictionBucket;
  status: 'pending' | 'settled' | 'void';
  pointsAwarded: number | null;
  outcome: 'exact' | 'adjacent' | 'miss' | 'void' | null;
  createdAt: string;
}

export interface UserActivityConversationItem {
  id: string;
  matchId: string;
  matchTitle: string;
  title: string;
  updatedAt: string;
}

export interface UserActivityDto {
  predictionStats: {
    totalPredictions: number;
    settledCount: number;
    exactHits: number;
    adjacentHits: number;
    totalPoints: number;
  };
  recentPredictions: UserActivityPredictionItem[];
  chatMessagesCount: number;
  recentConversations: UserActivityConversationItem[];
  activePushAlertsCount: number;
  activeSessionsCount: number;
}
