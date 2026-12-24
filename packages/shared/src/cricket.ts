import { z } from 'zod';
import {
  EXTRA_TYPES,
  MATCH_FORMATS,
  PREDICTION_BUCKETS,
  WICKET_TYPES,
  type ExtraType,
  type MatchFormat,
  type PredictionBucket,
  type WicketType,
} from './constants.js';

export const deliveryInputSchema = z
  .object({
    runs: z.number().int().min(0).max(6).optional(),
    extraType: z.enum(EXTRA_TYPES).optional(),
    isWicket: z.boolean().optional(),
    wicketType: z.enum(WICKET_TYPES).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const extraType = val.extraType ?? 'none';
    const runs = val.runs ?? 0;
    const isWicket = val.isWicket ?? false;
    const wicketType = val.wicketType;

    if (extraType === 'wide') {
      if (runs > 4) {
        ctx.addIssue({
          code: 'custom',
          path: ['runs'],
          message: 'Additional runs on a wide cannot exceed 4',
        });
      }
      if (isWicket && wicketType && wicketType !== 'stumped' && wicketType !== 'run_out') {
        ctx.addIssue({
          code: 'custom',
          path: ['wicketType'],
          message: `Cannot be dismissed "${wicketType}" off a wide`,
        });
      }
    }

    if (extraType === 'no_ball' && isWicket && wicketType && wicketType !== 'run_out') {
      ctx.addIssue({
        code: 'custom',
        path: ['wicketType'],
        message: `Cannot be dismissed "${wicketType}" off a no-ball`,
      });
    }

    if (
      (extraType === 'bye' || extraType === 'leg_bye') &&
      isWicket &&
      wicketType &&
      wicketType !== 'run_out'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['wicketType'],
        message: `Cannot be dismissed "${wicketType}" off a ${extraType}`,
      });
    }

    if (extraType === 'none' && isWicket && runs > 0 && wicketType !== 'run_out') {
      ctx.addIssue({
        code: 'custom',
        path: ['runs'],
        message: 'Batter runs on a wicket delivery are only valid on a run_out',
      });
    }
  });

export type DeliveryInput = z.infer<typeof deliveryInputSchema>;

export interface NormalizedDelivery {
  extraType: ExtraType;
  isLegal: boolean;
  runsBatter: number;
  runsExtras: number;
  runsTotal: number;
  runsForStrikeRotation: number;
  isWicket: boolean;
  wicketType: WicketType | null;
}

export interface InningsProgressInput {
  oversPerInnings: number;
  wicketsLimit: number;
  inningsNumber: 1 | 2;
  targetRuns: number | null;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  deliveriesInCurrentOver: number;
}

export interface NextBallState {
  overNumber: number;
  ballInOver: number;
  oversDisplay: string;
  runRateAfter: number;
  delivery: NormalizedDelivery;
  nextTotalRuns: number;
  nextWickets: number;
  nextLegalBalls: number;
  nextExtras: number;
  overCompleted: boolean;
  inningsEnded: boolean;
  matchEnded: boolean;
  targetReached: boolean;
  shouldSwapStrike: boolean;
  shouldRotateBowler: boolean;
}

export interface BallWireEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  cycleNumber: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  overs: string;
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  batterName: string;
  bowlerName: string;
  score: number;
  wickets: number;
  runRate: number;
  commentary: string | null;
  commentaryStatus: 'pending' | 'generated' | 'unavailable_quota' | 'failed';
  createdAt: string;
}

export const createMatchFormatSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[a-z0-9-]+$/),
    title: z.string().trim().min(3).max(120),
    format: z.enum(MATCH_FORMATS),
    oversPerInnings: z.number().int().min(1).max(50).optional(),
    teamAId: z.string().trim().min(2).max(20),
    teamBId: z.string().trim().min(2).max(20),
  })
  .refine((v) => v.teamAId !== v.teamBId, {
    message: 'teamAId and teamBId must be different teams',
    path: ['teamBId'],
  });

export function resolveOversForFormat(format: MatchFormat, customOvers?: number): number {
  switch (format) {
    case 'T5':
      return 5;
    case 'T10':
      return 10;
    case 'T20':
      return 20;
    case 'ODI':
      return 50;
    case 'CUSTOM':
      return customOvers ?? 5;
  }
}

export function formatOversDisplay(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsIntoOver = legalBalls % 6;
  return `${completedOvers}.${ballsIntoOver}`;
}

export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((totalRuns * 6) / legalBalls).toFixed(2));
}

export function normalizeDelivery(input: DeliveryInput): NormalizedDelivery {
  const extraType: ExtraType = input.extraType ?? 'none';
  const isWicket = input.isWicket ?? false;
  const rawRuns = input.runs ?? (extraType === 'bye' || extraType === 'leg_bye' ? 1 : 0);

  let defaultWicket: WicketType | null = null;
  if (isWicket) {
    if (input.wicketType) {
      defaultWicket = input.wicketType;
    } else if (extraType === 'none') {
      defaultWicket = 'caught';
    } else if (extraType === 'wide') {
      defaultWicket = 'stumped';
    } else {
      defaultWicket = 'run_out';
    }
  }

  switch (extraType) {
    case 'none':
      return {
        extraType,
        isLegal: true,
        runsBatter: rawRuns,
        runsExtras: 0,
        runsTotal: rawRuns,
        runsForStrikeRotation: rawRuns,
        isWicket,
        wicketType: defaultWicket,
      };
    case 'bye':
    case 'leg_bye':
      return {
        extraType,
        isLegal: true,
        runsBatter: 0,
        runsExtras: rawRuns,
        runsTotal: rawRuns,
        runsForStrikeRotation: rawRuns,
        isWicket,
        wicketType: defaultWicket,
      };
    case 'wide':
      return {
        extraType,
        isLegal: false,
        runsBatter: 0,
        runsExtras: 1 + rawRuns,
        runsTotal: 1 + rawRuns,
        runsForStrikeRotation: rawRuns,
        isWicket,
        wicketType: defaultWicket,
      };
    case 'no_ball':
      return {
        extraType,
        isLegal: false,
        runsBatter: rawRuns,
        runsExtras: 1,
        runsTotal: 1 + rawRuns,
        runsForStrikeRotation: rawRuns,
        isWicket,
        wicketType: defaultWicket,
      };
  }
}

export function computeNextBallState(
  innings: InningsProgressInput,
  input: DeliveryInput,
): NextBallState {
  // Pre-increment over attribution: legalBalls 0..5 -> over 1, 6..11 -> over 2.
  const overNumber = Math.floor(innings.legalBalls / 6) + 1;
  const ballInOver = innings.deliveriesInCurrentOver + 1;
  const delivery = normalizeDelivery(input);

  const nextTotalRuns = innings.totalRuns + delivery.runsTotal;
  const nextExtras = innings.extras + delivery.runsExtras;
  const nextWickets = innings.wickets + (delivery.isWicket ? 1 : 0);
  const nextLegalBalls = innings.legalBalls + (delivery.isLegal ? 1 : 0);

  const oversDisplay = formatOversDisplay(nextLegalBalls);
  const runRateAfter = calculateRunRate(nextTotalRuns, nextLegalBalls);

  const overCompleted = delivery.isLegal && nextLegalBalls > 0 && nextLegalBalls % 6 === 0;
  const maxLegalBalls = innings.oversPerInnings * 6;
  const targetReached =
    innings.inningsNumber === 2 &&
    innings.targetRuns !== null &&
    nextTotalRuns >= innings.targetRuns;
  const allOut = nextWickets >= innings.wicketsLimit;
  const oversExhausted = nextLegalBalls >= maxLegalBalls;
  const inningsEnded = targetReached || allOut || oversExhausted;
  const matchEnded = innings.inningsNumber === 2 && inningsEnded;

  const oddRunsSwap = delivery.runsForStrikeRotation % 2 === 1;
  const overEndSwap = overCompleted && !inningsEnded;
  const shouldSwapStrike = oddRunsSwap !== overEndSwap;

  return {
    overNumber,
    ballInOver,
    oversDisplay,
    runRateAfter,
    delivery,
    nextTotalRuns,
    nextWickets,
    nextLegalBalls,
    nextExtras,
    overCompleted,
    inningsEnded,
    matchEnded,
    targetReached,
    shouldSwapStrike,
    shouldRotateBowler: overCompleted && !inningsEnded,
  };
}

export function getRunsBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): { points: 0 | 3 | 10; outcome: 'exact' | 'adjacent' | 'miss' } {
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actual);
  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) return { points: 10, outcome: 'exact' };
  if (diff === 1) return { points: 3, outcome: 'adjacent' };
  return { points: 0, outcome: 'miss' };
}

export function computeNextPredictableTarget(params: {
  matchStatus: 'scheduled' | 'live' | 'completed';
  oversPerInnings: number;
  currentInnings: 1 | 2;
  currentInningsLegalBalls: number;
  currentOverStarted: boolean;
}): { innings: 1 | 2; over: number } | null {
  if (params.matchStatus === 'completed') return null;
  const currentOver = Math.min(
    params.oversPerInnings,
    Math.floor(params.currentInningsLegalBalls / 6) + 1,
  );
  if (!params.currentOverStarted && params.currentInningsLegalBalls % 6 === 0) {
    return { innings: params.currentInnings, over: currentOver };
  }
  if (currentOver < params.oversPerInnings) {
    return { innings: params.currentInnings, over: currentOver + 1 };
  }
  if (params.currentInnings === 1) {
    return { innings: 2, over: 1 };
  }
  return null;
}

export function pickSimulatedDelivery(randomValue: number = Math.random()): DeliveryInput {
  // Realistic white-ball delivery distribution weighted toward lively cricket action
  const r = Math.max(0, Math.min(0.999999, randomValue));
  if (r < 0.28) return { runs: 0, extraType: 'none', isWicket: false };
  if (r < 0.56) return { runs: 1, extraType: 'none', isWicket: false };
  if (r < 0.68) return { runs: 2, extraType: 'none', isWicket: false };
  if (r < 0.71) return { runs: 3, extraType: 'none', isWicket: false };
  if (r < 0.83) return { runs: 4, extraType: 'none', isWicket: false };
  if (r < 0.9) return { runs: 6, extraType: 'none', isWicket: false };
  if (r < 0.94) return { runs: 0, extraType: 'wide', isWicket: false };
  if (r < 0.96) return { runs: 1, extraType: 'no_ball', isWicket: false };
  if (r < 0.97) return { runs: 1, extraType: 'leg_bye', isWicket: false };
  if (r < 0.985) return { runs: 0, extraType: 'none', isWicket: true, wicketType: 'caught' };
  return { runs: 0, extraType: 'none', isWicket: true, wicketType: 'bowled' };
}
