import type { ExtraType, MatchFormat, WicketType } from '@krikbuzz/shared';

export interface BallFactContext {
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  overs: string;
  batterName: string;
  bowlerName: string;
  runsTotal: number;
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: WicketType | null;
  scoreAfter: number;
  wicketsAfter: number;
  runRateAfter: number;
}

export interface BatterStatFact {
  inningsNumber: 1 | 2;
  name: string;
  teamShortName: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
}

export interface BowlerStatFact {
  inningsNumber: 1 | 2;
  name: string;
  teamShortName: string;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverRunsFact {
  inningsNumber: 1 | 2;
  overNumber: number;
  runs: number;
}

export interface VerifiedMatchSnapshot {
  matchId: string;
  title: string;
  format: MatchFormat;
  oversPerInnings: number;
  status: 'scheduled' | 'live' | 'completed';
  cycleNumber: number;
  currentInnings: 1 | 2;
  targetRuns: number | null;
  resultText: string | null;
  teamAShortName: string;
  teamBShortName: string;
  inningsSummaries: Array<{
    inningsNumber: 1 | 2;
    battingTeamShortName: string;
    totalRuns: number;
    wickets: number;
    overs: string;
    runRate: number;
    extras: number;
  }>;
  topScorers: BatterStatFact[];
  topBowlers: BowlerStatFact[];
  overRunsBreakdown: OverRunsFact[];
  lastBall: BallFactContext | null;
}

export interface VerifiedInningsSnapshot {
  matchId: string;
  title: string;
  format: MatchFormat;
  cycleNumber: number;
  inningsNumber: 1 | 2;
  battingTeamShortName: string;
  bowlingTeamShortName: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  runRate: number;
  extras: number;
  topBatters: BatterStatFact[];
  topBowlers: BowlerStatFact[];
}

export interface CommentaryLineItem {
  seq: number;
  line: string;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  generateCommentaryBatch(balls: readonly BallFactContext[]): Promise<CommentaryLineItem[]>;
  answerMatchQuestion(
    question: string,
    snapshot: VerifiedMatchSnapshot,
  ): Promise<{ answer: string; refused: boolean }>;
  moderateChatMessage(text: string): Promise<{ blocked: boolean; reason?: string }>;
  generateInningsSummary(
    stats: VerifiedInningsSnapshot,
  ): Promise<{ highlights: [string, string, string] }>;
}

export class AIProviderError extends Error {
  readonly kind: 'rate_limit' | 'quota_exhausted' | 'unavailable' | 'malformed';

  constructor(
    kind: 'rate_limit' | 'quota_exhausted' | 'unavailable' | 'malformed',
    message: string,
  ) {
    super(message);
    this.name = 'AIProviderError';
    this.kind = kind;
  }
}
