import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import {
  calculateRunRate,
  computeNextPredictableTarget,
  formatOversDisplay,
  resolveOversForFormat,
  type BallWireEvent,
  type ExtraType,
  type MatchFormat,
  type WicketType,
} from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import {
  adminActions,
  ballCommentary,
  balls,
  innings,
  matches,
  playerInningsStats,
  players,
  teams,
} from '../db/schema.js';
import { AppError, isPgErrorCode } from '../lib/errors.js';

export interface TeamBadge {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
}

export interface MatchSummaryDto {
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
  scoreboard: {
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
  } | null;
}

export async function matchExists(db: AppDatabase, matchId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: matches.id })
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);
  return Boolean(row);
}

async function buildMatchSummaryDto(
  db: AppDatabase,
  matchRow: typeof matches.$inferSelect,
  teamMap: Map<string, TeamBadge>,
): Promise<MatchSummaryDto> {
  const teamA = teamMap.get(matchRow.teamAId) ?? {
    id: matchRow.teamAId,
    name: matchRow.teamAId.toUpperCase(),
    shortName: matchRow.teamAId.toUpperCase(),
    colorHex: '#1D4ED8',
  };
  const teamB = teamMap.get(matchRow.teamBId) ?? {
    id: matchRow.teamBId,
    name: matchRow.teamBId.toUpperCase(),
    shortName: matchRow.teamBId.toUpperCase(),
    colorHex: '#EAB308',
  };

  const currentInningsNum = matchRow.currentInnings as 1 | 2;
  const [activeInnings] = await db
    .select()
    .from(innings)
    .where(
      and(
        eq(innings.matchId, matchRow.id),
        eq(innings.cycleNumber, matchRow.cycleNumber),
        eq(innings.inningsNumber, currentInningsNum),
      ),
    )
    .limit(1);

  if (!activeInnings) {
    return {
      id: matchRow.id,
      title: matchRow.title,
      format: matchRow.format as MatchFormat,
      oversPerInnings: matchRow.oversPerInnings,
      wicketsLimit: matchRow.wicketsLimit,
      status: matchRow.status as 'scheduled' | 'live' | 'completed',
      isContinuousDemo: matchRow.isContinuousDemo,
      cycleNumber: matchRow.cycleNumber,
      currentInnings: currentInningsNum,
      currentOver: 1,
      lastSeq: matchRow.lastSeq,
      targetRuns: matchRow.targetRuns,
      winnerTeamId: matchRow.winnerTeamId,
      resultText: matchRow.resultText,
      teamA,
      teamB,
      nextPredictableTarget: null,
      scoreboard: null,
    };
  }

  const currentOver = Math.min(
    matchRow.oversPerInnings,
    Math.floor(activeInnings.legalBalls / 6) + 1,
  );
  const [overBallCount] = await db
    .select({ cnt: sql<number>`COUNT(*)::int` })
    .from(balls)
    .where(and(eq(balls.inningsId, activeInnings.id), eq(balls.overNumber, currentOver)));

  const currentOverStarted = (overBallCount?.cnt ?? 0) > 0;
  const nextPredictableTarget = computeNextPredictableTarget({
    matchStatus: matchRow.status as 'scheduled' | 'live' | 'completed',
    oversPerInnings: matchRow.oversPerInnings,
    currentInnings: currentInningsNum,
    currentInningsLegalBalls: activeInnings.legalBalls,
    currentOverStarted,
  });

  const activePlayerIds = [
    activeInnings.strikerPlayerId,
    activeInnings.nonStrikerPlayerId,
    activeInnings.currentBowlerId,
  ];
  const playerRows = await db
    .select({ id: players.id, name: players.name })
    .from(players)
    .where(
      sql`${players.id} IN (${sql.join(
        activePlayerIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  const playerNameMap = new Map(playerRows.map((p) => [p.id, p.name]));

  const battingShort =
    teamMap.get(activeInnings.battingTeamId)?.shortName ??
    activeInnings.battingTeamId.toUpperCase();
  const bowlingShort =
    teamMap.get(activeInnings.bowlingTeamId)?.shortName ??
    activeInnings.bowlingTeamId.toUpperCase();

  let requiredRunRate: number | null = null;
  if (currentInningsNum === 2 && matchRow.targetRuns !== null && matchRow.status !== 'completed') {
    const remainingBalls = matchRow.oversPerInnings * 6 - activeInnings.legalBalls;
    const runsNeeded = Math.max(0, matchRow.targetRuns - activeInnings.totalRuns);
    requiredRunRate =
      remainingBalls > 0 ? Number(((runsNeeded * 6) / remainingBalls).toFixed(2)) : null;
  }

  return {
    id: matchRow.id,
    title: matchRow.title,
    format: matchRow.format as MatchFormat,
    oversPerInnings: matchRow.oversPerInnings,
    wicketsLimit: matchRow.wicketsLimit,
    status: matchRow.status as 'scheduled' | 'live' | 'completed',
    isContinuousDemo: matchRow.isContinuousDemo,
    cycleNumber: matchRow.cycleNumber,
    currentInnings: currentInningsNum,
    currentOver,
    lastSeq: matchRow.lastSeq,
    targetRuns: matchRow.targetRuns,
    winnerTeamId: matchRow.winnerTeamId,
    resultText: matchRow.resultText,
    teamA,
    teamB,
    nextPredictableTarget,
    scoreboard: {
      innings: currentInningsNum,
      battingTeamShortName: battingShort,
      bowlingTeamShortName: bowlingShort,
      runs: activeInnings.totalRuns,
      wickets: activeInnings.wickets,
      overs: formatOversDisplay(activeInnings.legalBalls),
      legalBalls: activeInnings.legalBalls,
      extras: activeInnings.extras,
      runRate: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
      requiredRunRate,
      strikerName: playerNameMap.get(activeInnings.strikerPlayerId) ?? 'Striker',
      nonStrikerName: playerNameMap.get(activeInnings.nonStrikerPlayerId) ?? 'Non-Striker',
      bowlerName: playerNameMap.get(activeInnings.currentBowlerId) ?? 'Bowler',
    },
  };
}

export async function listMatchSummaries(db: AppDatabase): Promise<MatchSummaryDto[]> {
  const [allTeams, allMatches] = await Promise.all([
    db.select().from(teams),
    db.select().from(matches).orderBy(desc(matches.isContinuousDemo), desc(matches.createdAt)),
  ]);

  const teamMap = new Map<string, TeamBadge>(
    allTeams.map((t) => [
      t.id,
      { id: t.id, name: t.name, shortName: t.shortName, colorHex: t.colorHex },
    ]),
  );

  return Promise.all(allMatches.map((m) => buildMatchSummaryDto(db, m, teamMap)));
}

export async function getMatchSummary(db: AppDatabase, matchId: string): Promise<MatchSummaryDto> {
  const [matchRow] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!matchRow) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
  }
  const teamRows = await db.select().from(teams);
  const teamMap = new Map<string, TeamBadge>(
    teamRows.map((t) => [
      t.id,
      { id: t.id, name: t.name, shortName: t.shortName, colorHex: t.colorHex },
    ]),
  );
  return buildMatchSummaryDto(db, matchRow, teamMap);
}

export async function getMatchFullScorecard(db: AppDatabase, matchId: string) {
  const summary = await getMatchSummary(db, matchId);
  const cycleInnings = await db
    .select()
    .from(innings)
    .where(and(eq(innings.matchId, matchId), eq(innings.cycleNumber, summary.cycleNumber)))
    .orderBy(asc(innings.inningsNumber));

  const statsRows = await db
    .select({
      inningsId: playerInningsStats.inningsId,
      inningsNumber: playerInningsStats.inningsNumber,
      playerId: playerInningsStats.playerId,
      playerName: players.name,
      playerRole: players.role,
      battingOrder: players.battingOrder,
      runsScored: playerInningsStats.runsScored,
      ballsFaced: playerInningsStats.ballsFaced,
      fours: playerInningsStats.fours,
      sixes: playerInningsStats.sixes,
      isOut: playerInningsStats.isOut,
      dismissalText: playerInningsStats.dismissalText,
      oversBowledBalls: playerInningsStats.oversBowledBalls,
      runsConceded: playerInningsStats.runsConceded,
      wicketsTaken: playerInningsStats.wicketsTaken,
    })
    .from(playerInningsStats)
    .innerJoin(players, eq(players.id, playerInningsStats.playerId))
    .where(
      and(
        eq(playerInningsStats.matchId, matchId),
        eq(playerInningsStats.cycleNumber, summary.cycleNumber),
      ),
    )
    .orderBy(asc(playerInningsStats.inningsNumber), asc(players.battingOrder));

  const inningsCards = cycleInnings.map((inn) => {
    const innStats = statsRows.filter((s) => s.inningsId === inn.id);
    const battingCard = innStats
      .filter(
        (s) =>
          s.ballsFaced > 0 ||
          s.isOut ||
          s.playerId === inn.strikerPlayerId ||
          s.playerId === inn.nonStrikerPlayerId,
      )
      .map((s) => ({
        playerId: s.playerId,
        name: s.playerName,
        runs: s.runsScored,
        balls: s.ballsFaced,
        fours: s.fours,
        sixes: s.sixes,
        strikeRate: s.ballsFaced > 0 ? Number(((s.runsScored * 100) / s.ballsFaced).toFixed(1)) : 0,
        isOut: s.isOut,
        dismissalText: s.dismissalText,
        isOnStrike: s.playerId === inn.strikerPlayerId && inn.status === 'in_progress',
        isAtCrease:
          (s.playerId === inn.strikerPlayerId || s.playerId === inn.nonStrikerPlayerId) &&
          inn.status === 'in_progress',
      }));

    const bowlingCard = innStats
      .filter((s) => s.oversBowledBalls > 0 || s.playerId === inn.currentBowlerId)
      .map((s) => ({
        playerId: s.playerId,
        name: s.playerName,
        overs: formatOversDisplay(s.oversBowledBalls),
        runsConceded: s.runsConceded,
        wickets: s.wicketsTaken,
        economy:
          s.oversBowledBalls > 0
            ? Number(((s.runsConceded * 6) / s.oversBowledBalls).toFixed(2))
            : 0,
        isCurrentBowler: s.playerId === inn.currentBowlerId && inn.status === 'in_progress',
      }));

    return {
      inningsNumber: inn.inningsNumber as 1 | 2,
      battingTeamId: inn.battingTeamId,
      bowlingTeamId: inn.bowlingTeamId,
      totalRuns: inn.totalRuns,
      wickets: inn.wickets,
      overs: formatOversDisplay(inn.legalBalls),
      extras: inn.extras,
      runRate: calculateRunRate(inn.totalRuns, inn.legalBalls),
      status: inn.status,
      battingCard,
      bowlingCard,
    };
  });

  const recentBalls = await getBallsSince(db, matchId, Math.max(0, summary.lastSeq - 24));

  return {
    match: summary,
    innings: inningsCards,
    recentBalls,
  };
}

export async function getBallsSince(
  db: AppDatabase,
  matchId: string,
  sinceSeq: number,
): Promise<BallWireEvent[]> {
  const exists = await matchExists(db, matchId);
  if (!exists) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
  }

  const rows = await db
    .select({
      seq: balls.seq,
      matchId: balls.matchId,
      cycleNumber: balls.cycleNumber,
      innings: balls.inningsNumber,
      over: balls.overNumber,
      ballInOver: balls.ballInOver,
      overs: balls.oversDisplay,
      runs: balls.runsTotal,
      batterRuns: balls.runsBatter,
      extras: balls.runsExtras,
      extraType: balls.extraType,
      isLegal: balls.isLegal,
      isWicket: balls.isWicket,
      wicketType: balls.wicketType,
      score: balls.scoreAfter,
      wickets: balls.wicketsAfter,
      runRate: balls.runRateAfter,
      createdAt: balls.createdAt,
      batterId: balls.batterId,
      bowlerId: balls.bowlerId,
      commentary: ballCommentary.text,
      commentaryStatus: ballCommentary.status,
    })
    .from(balls)
    .leftJoin(ballCommentary, eq(ballCommentary.ballId, balls.id))
    .where(and(eq(balls.matchId, matchId), gt(balls.seq, sinceSeq)))
    .orderBy(asc(balls.seq));

  if (rows.length === 0) return [];

  const uniquePlayerIds = Array.from(new Set(rows.flatMap((r) => [r.batterId, r.bowlerId])));
  const playerRows = await db
    .select({ id: players.id, name: players.name })
    .from(players)
    .where(
      sql`${players.id} IN (${sql.join(
        uniquePlayerIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  const nameMap = new Map(playerRows.map((p) => [p.id, p.name]));

  return rows.map((r) => ({
    type: 'ball',
    seq: r.seq,
    matchId: r.matchId,
    cycleNumber: r.cycleNumber,
    innings: r.innings as 1 | 2,
    over: r.over,
    ballInOver: r.ballInOver,
    overs: r.overs,
    runs: r.runs,
    batterRuns: r.batterRuns,
    extras: r.extras,
    extraType: r.extraType as ExtraType,
    isLegal: r.isLegal,
    isWicket: r.isWicket,
    wicketType: (r.wicketType as WicketType | null) ?? null,
    batterName: nameMap.get(r.batterId) ?? 'Batter',
    bowlerName: nameMap.get(r.bowlerId) ?? 'Bowler',
    score: r.score,
    wickets: r.wickets,
    runRate: Number(r.runRate),
    commentary: r.commentary ?? null,
    commentaryStatus: (r.commentaryStatus ?? 'pending') as BallWireEvent['commentaryStatus'],
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createCustomMatch(
  db: AppDatabase,
  input: {
    id: string;
    title: string;
    format: MatchFormat;
    oversPerInnings?: number;
    teamAId: string;
    teamBId: string;
  },
  adminUserId: string,
): Promise<MatchSummaryDto> {
  const oversPerInnings = resolveOversForFormat(input.format, input.oversPerInnings);

  await db.transaction(async (tx) => {
    const teamRows = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(sql`${teams.id} IN (${input.teamAId}, ${input.teamBId})`);
    if (teamRows.length < 2) {
      throw new AppError(400, 'INVALID_TEAM', 'One or both specified team IDs do not exist');
    }

    try {
      await tx.insert(matches).values({
        id: input.id,
        title: input.title,
        format: input.format,
        oversPerInnings,
        wicketsLimit: 10,
        teamAId: input.teamAId,
        teamBId: input.teamBId,
        status: 'live',
        isContinuousDemo: false,
        cycleNumber: 1,
        currentInnings: 1,
        lastSeq: 0,
      });
    } catch (err) {
      if (isPgErrorCode(err, '23505')) {
        throw new AppError(409, 'MATCH_EXISTS', `Match "${input.id}" already exists`);
      }
      throw err;
    }

    const battingSquad = await tx
      .select()
      .from(players)
      .where(eq(players.teamId, input.teamAId))
      .orderBy(asc(players.battingOrder));
    const bowlingSquad = await tx
      .select()
      .from(players)
      .where(eq(players.teamId, input.teamBId))
      .orderBy(asc(players.battingOrder));

    const striker = battingSquad[0];
    const nonStriker = battingSquad[1];
    const openerBowler =
      bowlingSquad.find((p) => p.role === 'bowler') ?? bowlingSquad[bowlingSquad.length - 1];

    if (!striker || !nonStriker || !openerBowler) {
      throw new AppError(500, 'INVALID_SQUAD', 'Team squads lack batters or bowlers');
    }

    const [createdInnings] = await tx
      .insert(innings)
      .values({
        matchId: input.id,
        cycleNumber: 1,
        inningsNumber: 1,
        battingTeamId: input.teamAId,
        bowlingTeamId: input.teamBId,
        strikerPlayerId: striker.id,
        nonStrikerPlayerId: nonStriker.id,
        currentBowlerId: openerBowler.id,
        status: 'in_progress',
      })
      .returning();

    if (createdInnings) {
      await tx.insert(playerInningsStats).values([
        {
          inningsId: createdInnings.id,
          matchId: input.id,
          cycleNumber: 1,
          inningsNumber: 1,
          playerId: striker.id,
        },
        {
          inningsId: createdInnings.id,
          matchId: input.id,
          cycleNumber: 1,
          inningsNumber: 1,
          playerId: nonStriker.id,
        },
        {
          inningsId: createdInnings.id,
          matchId: input.id,
          cycleNumber: 1,
          inningsNumber: 1,
          playerId: openerBowler.id,
        },
      ]);
    }

    await tx.insert(adminActions).values({
      adminUserId,
      matchId: input.id,
      action: 'create_match',
      payloadJson: {
        format: input.format,
        oversPerInnings,
        teamAId: input.teamAId,
        teamBId: input.teamBId,
      },
    });
  });

  return getMatchSummary(db, input.id);
}
