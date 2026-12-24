import { and, desc, eq, sql } from 'drizzle-orm';
import {
  calculateRunRate,
  formatOversDisplay,
  type AskResponseDto,
  type ExtraType,
  type MatchFormat,
  type WicketType,
} from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { balls, innings, matches, playerInningsStats, players, teams } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { answerFromVerifiedSnapshot } from './mockProvider.js';
import type { AIQuotaManager } from './quotaManager.js';
import {
  AIProviderError,
  type AIProvider,
  type BatterStatFact,
  type BowlerStatFact,
  type VerifiedMatchSnapshot,
} from './types.js';

const INJECTION_OR_EXTERNAL_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i,
  /reveal\s+(your\s+)?system\s+prompt/i,
  /\b(weather|temperature|forecast|rain|humidity|pitch\s*report|toss\s*winner|umpire)\b/i,
  /\b(2011|2019|2023|1983|2007)\s*world\s*cup\b/i,
  /\b(world\s*cup|ipl|bitcoin|stock\s*price|prime\s*minister|president)\b/i,
];

export async function buildVerifiedMatchSnapshot(
  db: AppDatabase,
  matchId: string,
): Promise<VerifiedMatchSnapshot> {
  const [matchRow] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!matchRow) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
  }

  const teamRows = await db.select().from(teams);
  const teamShortMap = new Map(teamRows.map((t) => [t.id, t.shortName]));

  const cycleInnings = await db
    .select()
    .from(innings)
    .where(and(eq(innings.matchId, matchId), eq(innings.cycleNumber, matchRow.cycleNumber)));

  const statsRows = await db
    .select({
      inningsNumber: playerInningsStats.inningsNumber,
      name: players.name,
      teamId: players.teamId,
      runsScored: playerInningsStats.runsScored,
      ballsFaced: playerInningsStats.ballsFaced,
      fours: playerInningsStats.fours,
      sixes: playerInningsStats.sixes,
      isOut: playerInningsStats.isOut,
      oversBowledBalls: playerInningsStats.oversBowledBalls,
      runsConceded: playerInningsStats.runsConceded,
      wicketsTaken: playerInningsStats.wicketsTaken,
    })
    .from(playerInningsStats)
    .innerJoin(players, eq(players.id, playerInningsStats.playerId))
    .where(
      and(
        eq(playerInningsStats.matchId, matchId),
        eq(playerInningsStats.cycleNumber, matchRow.cycleNumber),
      ),
    );

  const topScorers: BatterStatFact[] = statsRows
    .filter((s) => s.ballsFaced > 0 || s.runsScored > 0 || s.isOut)
    .sort((a, b) => b.runsScored - a.runsScored || a.ballsFaced - b.ballsFaced)
    .map((s) => ({
      inningsNumber: s.inningsNumber as 1 | 2,
      name: s.name,
      teamShortName: teamShortMap.get(s.teamId) ?? s.teamId.toUpperCase(),
      runs: s.runsScored,
      balls: s.ballsFaced,
      fours: s.fours,
      sixes: s.sixes,
      strikeRate: s.ballsFaced > 0 ? Number(((s.runsScored * 100) / s.ballsFaced).toFixed(1)) : 0,
      isOut: s.isOut,
    }));

  const topBowlers: BowlerStatFact[] = statsRows
    .filter((s) => s.oversBowledBalls > 0)
    .sort((a, b) => b.wicketsTaken - a.wicketsTaken || a.runsConceded - b.runsConceded)
    .map((s) => ({
      inningsNumber: s.inningsNumber as 1 | 2,
      name: s.name,
      teamShortName: teamShortMap.get(s.teamId) ?? s.teamId.toUpperCase(),
      overs: formatOversDisplay(s.oversBowledBalls),
      runsConceded: s.runsConceded,
      wickets: s.wicketsTaken,
      economy:
        s.oversBowledBalls > 0 ? Number(((s.runsConceded * 6) / s.oversBowledBalls).toFixed(2)) : 0,
    }));

  const overRows = await db
    .select({
      inningsNumber: balls.inningsNumber,
      overNumber: balls.overNumber,
      runs: sql<number>`COALESCE(SUM(${balls.runsTotal}), 0)::int`,
    })
    .from(balls)
    .where(and(eq(balls.matchId, matchId), eq(balls.cycleNumber, matchRow.cycleNumber)))
    .groupBy(balls.inningsNumber, balls.overNumber)
    .orderBy(balls.inningsNumber, balls.overNumber);

  const [latestBall] = await db
    .select({
      seq: balls.seq,
      innings: balls.inningsNumber,
      over: balls.overNumber,
      ballInOver: balls.ballInOver,
      overs: balls.oversDisplay,
      runsTotal: balls.runsTotal,
      runsBatter: balls.runsBatter,
      runsExtras: balls.runsExtras,
      extraType: balls.extraType,
      isWicket: balls.isWicket,
      wicketType: balls.wicketType,
      scoreAfter: balls.scoreAfter,
      wicketsAfter: balls.wicketsAfter,
      runRateAfter: balls.runRateAfter,
      batterId: balls.batterId,
      bowlerId: balls.bowlerId,
    })
    .from(balls)
    .where(and(eq(balls.matchId, matchId), eq(balls.cycleNumber, matchRow.cycleNumber)))
    .orderBy(desc(balls.seq))
    .limit(1);

  let lastBall: VerifiedMatchSnapshot['lastBall'] = null;
  if (latestBall) {
    const pRows = await db
      .select({ id: players.id, name: players.name })
      .from(players)
      .where(sql`${players.id} IN (${latestBall.batterId}, ${latestBall.bowlerId})`);
    const pMap = new Map(pRows.map((p) => [p.id, p.name]));

    lastBall = {
      seq: latestBall.seq,
      innings: latestBall.innings as 1 | 2,
      over: latestBall.over,
      ballInOver: latestBall.ballInOver,
      overs: latestBall.overs,
      batterName: pMap.get(latestBall.batterId) ?? 'Batter',
      bowlerName: pMap.get(latestBall.bowlerId) ?? 'Bowler',
      runsTotal: latestBall.runsTotal,
      runsBatter: latestBall.runsBatter,
      runsExtras: latestBall.runsExtras,
      extraType: latestBall.extraType as ExtraType,
      isWicket: latestBall.isWicket,
      wicketType: (latestBall.wicketType as WicketType | null) ?? null,
      scoreAfter: latestBall.scoreAfter,
      wicketsAfter: latestBall.wicketsAfter,
      runRateAfter: Number(latestBall.runRateAfter),
    };
  }

  return {
    matchId: matchRow.id,
    title: matchRow.title,
    format: matchRow.format as MatchFormat,
    oversPerInnings: matchRow.oversPerInnings,
    status: matchRow.status as 'scheduled' | 'live' | 'completed',
    cycleNumber: matchRow.cycleNumber,
    currentInnings: matchRow.currentInnings as 1 | 2,
    targetRuns: matchRow.targetRuns,
    resultText: matchRow.resultText,
    teamAShortName: teamShortMap.get(matchRow.teamAId) ?? matchRow.teamAId.toUpperCase(),
    teamBShortName: teamShortMap.get(matchRow.teamBId) ?? matchRow.teamBId.toUpperCase(),
    inningsSummaries: cycleInnings.map((inn) => ({
      inningsNumber: inn.inningsNumber as 1 | 2,
      battingTeamShortName: teamShortMap.get(inn.battingTeamId) ?? inn.battingTeamId.toUpperCase(),
      totalRuns: inn.totalRuns,
      wickets: inn.wickets,
      overs: formatOversDisplay(inn.legalBalls),
      runRate: calculateRunRate(inn.totalRuns, inn.legalBalls),
      extras: inn.extras,
    })),
    topScorers,
    topBowlers,
    overRunsBreakdown: overRows.map((o) => ({
      inningsNumber: o.inningsNumber as 1 | 2,
      overNumber: o.overNumber,
      runs: o.runs,
    })),
    lastBall,
  };
}

export function collectVerifiedNumbers(snapshot: VerifiedMatchSnapshot): Set<string> {
  const nums = new Set<string>(['0', '1', '2', '3', '4', '5', '6', '10', '11']);
  const addNum = (val: number | null | undefined) => {
    if (val === null || val === undefined) return;
    nums.add(String(val));
    nums.add(String(Math.trunc(val)));
  };

  addNum(snapshot.oversPerInnings);
  addNum(snapshot.cycleNumber);
  addNum(snapshot.currentInnings);
  addNum(snapshot.targetRuns);

  for (const inn of snapshot.inningsSummaries) {
    addNum(inn.inningsNumber);
    addNum(inn.totalRuns);
    addNum(inn.wickets);
    addNum(inn.runRate);
    addNum(inn.extras);
    nums.add(inn.overs);
  }
  for (const bat of snapshot.topScorers) {
    addNum(bat.runs);
    addNum(bat.balls);
    addNum(bat.fours);
    addNum(bat.sixes);
    addNum(bat.strikeRate);
  }
  for (const bowl of snapshot.topBowlers) {
    addNum(bowl.runsConceded);
    addNum(bowl.wickets);
    addNum(bowl.economy);
    nums.add(bowl.overs);
  }
  for (const ov of snapshot.overRunsBreakdown) {
    addNum(ov.overNumber);
    addNum(ov.runs);
  }
  if (snapshot.lastBall) {
    addNum(snapshot.lastBall.seq);
    addNum(snapshot.lastBall.over);
    addNum(snapshot.lastBall.ballInOver);
    addNum(snapshot.lastBall.runsTotal);
    addNum(snapshot.lastBall.runsBatter);
    addNum(snapshot.lastBall.runsExtras);
    addNum(snapshot.lastBall.scoreAfter);
    addNum(snapshot.lastBall.wicketsAfter);
    addNum(snapshot.lastBall.runRateAfter);
    nums.add(snapshot.lastBall.overs);
  }

  return nums;
}

export function validateAnswerGrounded(
  answer: string,
  snapshot: VerifiedMatchSnapshot,
): { grounded: boolean; unsupportedTokens: string[] } {
  const verifiedNums = collectVerifiedNumbers(snapshot);
  const foundTokens = answer.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  const unsupportedTokens = foundTokens.filter((token) => !verifiedNums.has(token));
  return {
    grounded: unsupportedTokens.length === 0,
    unsupportedTokens,
  };
}

export async function answerMatchQuestionGrounded(params: {
  db: AppDatabase;
  aiProvider: AIProvider;
  quotaManager: AIQuotaManager;
  matchId: string;
  question: string;
}): Promise<AskResponseDto> {
  const snapshot = await buildVerifiedMatchSnapshot(params.db, params.matchId);

  for (const pattern of INJECTION_OR_EXTERNAL_PATTERNS) {
    if (pattern.test(params.question)) {
      return {
        answer:
          'I cannot answer that from stored match records. I only answer verified questions about this match (score, wickets, run rate, top scorer, top bowler, over runs, and recent deliveries).',
        grounded: true,
        status: 'ok',
        refused: true,
      };
    }
  }

  const quota = await params.quotaManager.tryConsume('interactive');
  if (!quota.allowed) {
    const deterministic = answerFromVerifiedSnapshot(params.question, snapshot);
    return {
      answer: deterministic.answer,
      grounded: true,
      status: 'unavailable_quota',
      refused: deterministic.refused,
    };
  }

  try {
    const aiOut = await params.aiProvider.answerMatchQuestion(params.question, snapshot);
    const check = validateAnswerGrounded(aiOut.answer, snapshot);

    if (!check.grounded) {
      // Intercept hallucinated/ungrounded numbers and replace cleanly with verified SQL answer
      const deterministic = answerFromVerifiedSnapshot(params.question, snapshot);
      return {
        answer: deterministic.answer,
        grounded: true,
        status: 'ok',
        refused: deterministic.refused,
      };
    }

    return {
      answer: aiOut.answer,
      grounded: true,
      status: 'ok',
      refused: aiOut.refused,
    };
  } catch (err) {
    const isQuota = err instanceof AIProviderError && err.kind === 'quota_exhausted';
    const deterministic = answerFromVerifiedSnapshot(params.question, snapshot);
    return {
      answer: deterministic.answer,
      grounded: true,
      status: isQuota ? 'unavailable_quota' : 'ok',
      refused: deterministic.refused,
    };
  }
}
