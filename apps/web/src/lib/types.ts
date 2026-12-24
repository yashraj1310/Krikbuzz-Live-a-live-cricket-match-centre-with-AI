import type { BallWireEvent, MatchFormat } from '@krikbuzz/shared';

export interface TeamBadge {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
}

export interface MatchScoreboard {
  innings: 1 | 2;
  battingTeamShortName: string;
  bowlingTeamShortName: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  extras: number;
  runRate: number;
  requiredRunRate: number | null;
  strikerName: string;
  nonStrikerName: string;
  bowlerName: string;
}

export interface MatchSummary {
  id: string;
  title: string;
  format: MatchFormat;
  oversPerInnings: number;
  wicketsLimit: number;
  status: 'scheduled' | 'live' | 'completed';
  isContinuousDemo: boolean;
  cycleNumber: number;
  currentInnings: 1 | 2;
  currentOver: number;
  lastSeq: number;
  targetRuns: number | null;
  winnerTeamId: string | null;
  resultText: string | null;
  teamA: TeamBadge;
  teamB: TeamBadge;
  nextPredictableTarget: { innings: 1 | 2; over: number } | null;
  scoreboard: MatchScoreboard | null;
}

export interface BattingCardRow {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalText: string | null;
  isOnStrike: boolean;
  isAtCrease: boolean;
}

export interface BowlingCardRow {
  playerId: string;
  name: string;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
  isCurrentBowler: boolean;
}

export interface InningsCard {
  inningsNumber: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  extras: number;
  runRate: number;
  status: 'in_progress' | 'completed';
  battingCard: BattingCardRow[];
  bowlingCard: BowlingCardRow[];
}

export interface FullMatchScorecard {
  match: MatchSummary;
  innings: InningsCard[];
  recentBalls: BallWireEvent[];
}

export interface AdminStatusDto {
  status: string;
  role: string;
  aiProvider: string;
  demoOversPerInnings: number;
  wsConnectedClients: number;
  aiQuota: {
    dateUtc: string;
    commentary: { used: number; limit: number };
    summary: { used: number; limit: number };
    interactive: { used: number; limit: number };
  };
}

export interface ModerationLogRow {
  id: string;
  matchId: string;
  decision: 'blocked' | 'allowed';
  reason: string;
  detector: 'deterministic' | 'ai' | 'hybrid_fallback';
  createdAt: string;
}

export interface AuthProfileMeta {
  hasPassword: boolean;
  googleLinked: boolean;
  avatarUrl: string | null;
}

export interface AccountExportDto {
  exportedAt: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    createdAt: string;
  };
  predictions: unknown[];
  chatMessages: unknown[];
  sessions: unknown[];
}
