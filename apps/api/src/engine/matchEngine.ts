import { and, asc, eq, lt, sql } from 'drizzle-orm';
import {
  computeNextBallState,
  getRunsBucket,
  normalizeDelivery,
  pickSimulatedDelivery,
  scorePrediction,
  type BallWireEvent,
  type DeliveryInput,
  type PredictionBucket,
} from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import {
  ballCommentary,
  balls,
  innings,
  inningsSummaries,
  leaderboardEntries,
  matches,
  outboxEvents,
  playerInningsStats,
  players,
  predictionResults,
  predictions,
  teams,
} from '../db/schema.js';
import { AppError } from '../lib/errors.js';

type DbTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export interface CommittedBallResult {
  ballId: string;
  ballEvent: BallWireEvent;
  outboxEventIds: number[];
  settledPredictionsCount: number;
  overCompleted: boolean;
  inningsEnded: boolean;
  matchEnded: boolean;
  cycleNumber: number;
  inningsNumber: 1 | 2;
}

async function getTeamShortName(tx: DbTransaction, teamId: string): Promise<string> {
  const [team] = await tx
    .select({ shortName: teams.shortName })
    .from(teams)
    .where(eq(teams.id, teamId))
    .limit(1);
  return team?.shortName ?? teamId.toUpperCase();
}

async function getBowlingPool(tx: DbTransaction, bowlingTeamId: string) {
  const squad = await tx
    .select()
    .from(players)
    .where(eq(players.teamId, bowlingTeamId))
    .orderBy(asc(players.battingOrder));

  const specialists = squad.filter((p) => p.role === 'bowler' || p.role === 'allrounder');
  return specialists.length >= 2 ? specialists : squad.slice(-5);
}

async function createFreshInnings(params: {
  tx: DbTransaction;
  matchId: string;
  cycleNumber: number;
  inningsNumber: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
}) {
  const battingSquad = await params.tx
    .select()
    .from(players)
    .where(eq(players.teamId, params.battingTeamId))
    .orderBy(asc(players.battingOrder));

  const bowlingPool = await getBowlingPool(params.tx, params.bowlingTeamId);

  const striker = battingSquad[0];
  const nonStriker = battingSquad[1];
  const openerBowler = bowlingPool[bowlingPool.length - 1] ?? bowlingPool[0];

  if (!striker || !nonStriker || !openerBowler) {
    throw new AppError(500, 'INVALID_SQUAD', 'Team squads lack batters or bowlers');
  }

  const [created] = await params.tx
    .insert(innings)
    .values({
      matchId: params.matchId,
      cycleNumber: params.cycleNumber,
      inningsNumber: params.inningsNumber,
      battingTeamId: params.battingTeamId,
      bowlingTeamId: params.bowlingTeamId,
      strikerPlayerId: striker.id,
      nonStrikerPlayerId: nonStriker.id,
      currentBowlerId: openerBowler.id,
      status: 'in_progress',
    })
    .returning();

  if (!created) {
    throw new AppError(500, 'INNINGS_CREATE_FAILED', 'Unable to initialize innings');
  }

  await params.tx
    .insert(playerInningsStats)
    .values([
      {
        inningsId: created.id,
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        inningsNumber: params.inningsNumber,
        playerId: striker.id,
      },
      {
        inningsId: created.id,
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        inningsNumber: params.inningsNumber,
        playerId: nonStriker.id,
      },
      {
        inningsId: created.id,
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        inningsNumber: params.inningsNumber,
        playerId: openerBowler.id,
      },
    ])
    .onConflictDoNothing();

  return created;
}

async function pruneOldDemoCycles(
  tx: DbTransaction,
  matchId: string,
  newCycleNumber: number,
  currentLastSeq: number,
): Promise<void> {
  const minRetainedCycle = newCycleNumber - 4;
  if (minRetainedCycle <= 1) return;

  await tx
    .delete(balls)
    .where(and(eq(balls.matchId, matchId), lt(balls.cycleNumber, minRetainedCycle)));
  await tx
    .delete(innings)
    .where(and(eq(innings.matchId, matchId), lt(innings.cycleNumber, minRetainedCycle)));
  await tx
    .delete(inningsSummaries)
    .where(
      and(
        eq(inningsSummaries.matchId, matchId),
        lt(inningsSummaries.cycleNumber, minRetainedCycle),
      ),
    );
  await tx
    .delete(predictions)
    .where(and(eq(predictions.matchId, matchId), lt(predictions.cycleNumber, minRetainedCycle)));
  await tx
    .delete(outboxEvents)
    .where(
      and(
        eq(outboxEvents.matchId, matchId),
        sql`${outboxEvents.publishedAt} IS NOT NULL`,
        lt(outboxEvents.seq, Math.max(0, currentLastSeq - 400)),
      ),
    );
}

async function settleCompletedOverPredictions(params: {
  tx: DbTransaction;
  matchId: string;
  cycleNumber: number;
  inningsId: string;
  inningsNumber: 1 | 2;
  overNumber: number;
}): Promise<number> {
  const sumRes = await params.tx
    .select({
      overRuns: sql<number>`COALESCE(SUM(${balls.runsTotal}), 0)::int`,
    })
    .from(balls)
    .where(and(eq(balls.inningsId, params.inningsId), eq(balls.overNumber, params.overNumber)));

  const actualRuns = sumRes[0]?.overRuns ?? 0;
  const actualBucket = getRunsBucket(actualRuns);

  const claimed = await params.tx
    .update(predictions)
    .set({ status: 'settled' })
    .where(
      and(
        eq(predictions.matchId, params.matchId),
        eq(predictions.cycleNumber, params.cycleNumber),
        eq(predictions.inningsNumber, params.inningsNumber),
        eq(predictions.overNumber, params.overNumber),
        eq(predictions.status, 'pending'),
      ),
    )
    .returning();

  for (const pred of claimed) {
    const scored = scorePrediction(pred.bucket as PredictionBucket, actualBucket);

    const insertedResult = await params.tx
      .insert(predictionResults)
      .values({
        predictionId: pred.id,
        userId: pred.userId,
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        inningsNumber: params.inningsNumber,
        overNumber: params.overNumber,
        actualRuns,
        actualBucket,
        pointsAwarded: scored.points,
        outcome: scored.outcome,
      })
      .onConflictDoNothing({ target: predictionResults.predictionId })
      .returning({ id: predictionResults.id });

    if (insertedResult.length > 0) {
      const exactInc = scored.outcome === 'exact' ? 1 : 0;
      const adjInc = scored.outcome === 'adjacent' ? 1 : 0;

      await params.tx
        .insert(leaderboardEntries)
        .values({
          matchId: params.matchId,
          userId: pred.userId,
          totalPoints: scored.points,
          exactHits: exactInc,
          adjacentHits: adjInc,
          predictionsCount: 1,
        })
        .onConflictDoUpdate({
          target: [leaderboardEntries.matchId, leaderboardEntries.userId],
          set: {
            totalPoints: sql`${leaderboardEntries.totalPoints} + ${scored.points}`,
            exactHits: sql`${leaderboardEntries.exactHits} + ${exactInc}`,
            adjacentHits: sql`${leaderboardEntries.adjacentHits} + ${adjInc}`,
            predictionsCount: sql`${leaderboardEntries.predictionsCount} + 1`,
            updatedAt: new Date(),
          },
        });
    }
  }

  return claimed.length;
}

async function voidUnstartedOverPredictions(params: {
  tx: DbTransaction;
  matchId: string;
  cycleNumber: number;
  inningsNumber: 1 | 2;
  lastPlayedOver: number;
}): Promise<number> {
  const voided = await params.tx
    .update(predictions)
    .set({ status: 'void' })
    .where(
      and(
        eq(predictions.matchId, params.matchId),
        eq(predictions.cycleNumber, params.cycleNumber),
        eq(predictions.inningsNumber, params.inningsNumber),
        sql`${predictions.overNumber} > ${params.lastPlayedOver}`,
        eq(predictions.status, 'pending'),
      ),
    )
    .returning();

  for (const pred of voided) {
    await params.tx
      .insert(predictionResults)
      .values({
        predictionId: pred.id,
        userId: pred.userId,
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        inningsNumber: params.inningsNumber,
        overNumber: pred.overNumber,
        actualRuns: 0,
        actualBucket: '0-5',
        pointsAwarded: 0,
        outcome: 'void',
      })
      .onConflictDoNothing({ target: predictionResults.predictionId });
  }

  return voided.length;
}

export async function bowlDelivery(
  db: AppDatabase,
  matchId: string,
  deliveryInput?: DeliveryInput,
  source: 'simulator' | 'admin' = 'simulator',
): Promise<CommittedBallResult> {
  const resolvedInput = deliveryInput ?? pickSimulatedDelivery();

  return db.transaction(async (tx) => {
    const lockedMatchRes = await tx
      .select()
      .from(matches)
      .where(eq(matches.id, matchId))
      .for('update');
    let matchRow = lockedMatchRes[0];

    if (!matchRow) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
    }

    if (matchRow.status === 'completed') {
      if (!matchRow.isContinuousDemo) {
        throw new AppError(409, 'MATCH_COMPLETED', `Match "${matchId}" is already completed`);
      }

      const nextCycle = matchRow.cycleNumber + 1;
      await pruneOldDemoCycles(tx, matchId, nextCycle, matchRow.lastSeq);

      const [updatedMatch] = await tx
        .update(matches)
        .set({
          status: 'live',
          cycleNumber: nextCycle,
          currentInnings: 1,
          targetRuns: null,
          winnerTeamId: null,
          resultText: null,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, matchId))
        .returning();

      if (!updatedMatch) {
        throw new AppError(500, 'MATCH_RESET_FAILED', 'Unable to start next demo cycle');
      }
      matchRow = updatedMatch;

      await createFreshInnings({
        tx,
        matchId,
        cycleNumber: nextCycle,
        inningsNumber: 1,
        battingTeamId: matchRow.teamAId,
        bowlingTeamId: matchRow.teamBId,
      });
    } else if (matchRow.status === 'scheduled') {
      const [activated] = await tx
        .update(matches)
        .set({ status: 'live', updatedAt: new Date() })
        .where(eq(matches.id, matchId))
        .returning();
      if (activated) matchRow = activated;
    }

    const currentInningsNum = matchRow.currentInnings as 1 | 2;
    const [activeInnings] = await tx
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
      throw new AppError(500, 'INNINGS_MISSING', 'Active innings record not found');
    }

    const overNumberBefore = Math.floor(activeInnings.legalBalls / 6) + 1;
    const countRes = await tx
      .select({ cnt: sql<number>`COUNT(*)::int` })
      .from(balls)
      .where(and(eq(balls.inningsId, activeInnings.id), eq(balls.overNumber, overNumberBefore)));
    const deliveriesInCurrentOver = countRes[0]?.cnt ?? 0;

    // Validate normalized delivery early
    normalizeDelivery(resolvedInput);
    const nextState = computeNextBallState(
      {
        oversPerInnings: matchRow.oversPerInnings,
        wicketsLimit: matchRow.wicketsLimit,
        inningsNumber: currentInningsNum,
        targetRuns: matchRow.targetRuns,
        totalRuns: activeInnings.totalRuns,
        wickets: activeInnings.wickets,
        legalBalls: activeInnings.legalBalls,
        extras: activeInnings.extras,
        deliveriesInCurrentOver,
      },
      resolvedInput,
    );

    const nextSeq = matchRow.lastSeq + 1;

    const [strikerPlayer] = await tx
      .select()
      .from(players)
      .where(eq(players.id, activeInnings.strikerPlayerId))
      .limit(1);
    const [bowlerPlayer] = await tx
      .select()
      .from(players)
      .where(eq(players.id, activeInnings.currentBowlerId))
      .limit(1);

    const batterName = strikerPlayer?.name ?? 'Batter';
    const bowlerName = bowlerPlayer?.name ?? 'Bowler';

    const dismissedPlayerId = nextState.delivery.isWicket ? activeInnings.strikerPlayerId : null;

    const [insertedBall] = await tx
      .insert(balls)
      .values({
        matchId: matchRow.id,
        cycleNumber: matchRow.cycleNumber,
        inningsId: activeInnings.id,
        inningsNumber: currentInningsNum,
        seq: nextSeq,
        overNumber: nextState.overNumber,
        ballInOver: nextState.ballInOver,
        oversDisplay: nextState.oversDisplay,
        batterId: activeInnings.strikerPlayerId,
        nonStrikerId: activeInnings.nonStrikerPlayerId,
        bowlerId: activeInnings.currentBowlerId,
        runsTotal: nextState.delivery.runsTotal,
        runsBatter: nextState.delivery.runsBatter,
        runsExtras: nextState.delivery.runsExtras,
        extraType: nextState.delivery.extraType,
        isLegal: nextState.delivery.isLegal,
        isWicket: nextState.delivery.isWicket,
        wicketType: nextState.delivery.wicketType,
        dismissedPlayerId,
        scoreAfter: nextState.nextTotalRuns,
        wicketsAfter: nextState.nextWickets,
        runRateAfter: nextState.runRateAfter.toFixed(2),
        source,
      })
      .returning();

    if (!insertedBall) {
      throw new AppError(500, 'BALL_INSERT_FAILED', 'Failed to persist ball delivery');
    }

    await tx.insert(ballCommentary).values({
      ballId: insertedBall.id,
      matchId: matchRow.id,
      seq: nextSeq,
      status: 'pending',
    });

    // Update striker batting stats atomically
    const batterBallFacedInc = nextState.delivery.extraType !== 'wide' ? 1 : 0;
    const fourInc = nextState.delivery.runsBatter === 4 ? 1 : 0;
    const sixInc = nextState.delivery.runsBatter === 6 ? 1 : 0;
    const dismissalLabel = nextState.delivery.isWicket
      ? `${nextState.delivery.wicketType ?? 'out'} b ${bowlerName}`
      : null;

    await tx
      .insert(playerInningsStats)
      .values({
        inningsId: activeInnings.id,
        matchId: matchRow.id,
        cycleNumber: matchRow.cycleNumber,
        inningsNumber: currentInningsNum,
        playerId: activeInnings.strikerPlayerId,
        runsScored: nextState.delivery.runsBatter,
        ballsFaced: batterBallFacedInc,
        fours: fourInc,
        sixes: sixInc,
        isOut: nextState.delivery.isWicket,
        dismissalText: dismissalLabel,
      })
      .onConflictDoUpdate({
        target: [playerInningsStats.inningsId, playerInningsStats.playerId],
        set: {
          runsScored: sql`${playerInningsStats.runsScored} + ${nextState.delivery.runsBatter}`,
          ballsFaced: sql`${playerInningsStats.ballsFaced} + ${batterBallFacedInc}`,
          fours: sql`${playerInningsStats.fours} + ${fourInc}`,
          sixes: sql`${playerInningsStats.sixes} + ${sixInc}`,
          ...(nextState.delivery.isWicket ? { isOut: true, dismissalText: dismissalLabel } : {}),
        },
      });

    // Update bowler stats atomically (byes/leg-byes do not count against bowler runs conceded; run_out not credited as bowler wicket)
    const bowlerBallInc = nextState.delivery.isLegal ? 1 : 0;
    const bowlerRunsInc =
      nextState.delivery.extraType === 'bye' || nextState.delivery.extraType === 'leg_bye'
        ? 0
        : nextState.delivery.runsTotal;
    const bowlerWicketInc =
      nextState.delivery.isWicket && nextState.delivery.wicketType !== 'run_out' ? 1 : 0;

    await tx
      .insert(playerInningsStats)
      .values({
        inningsId: activeInnings.id,
        matchId: matchRow.id,
        cycleNumber: matchRow.cycleNumber,
        inningsNumber: currentInningsNum,
        playerId: activeInnings.currentBowlerId,
        oversBowledBalls: bowlerBallInc,
        runsConceded: bowlerRunsInc,
        wicketsTaken: bowlerWicketInc,
      })
      .onConflictDoUpdate({
        target: [playerInningsStats.inningsId, playerInningsStats.playerId],
        set: {
          oversBowledBalls: sql`${playerInningsStats.oversBowledBalls} + ${bowlerBallInc}`,
          runsConceded: sql`${playerInningsStats.runsConceded} + ${bowlerRunsInc}`,
          wicketsTaken: sql`${playerInningsStats.wicketsTaken} + ${bowlerWicketInc}`,
        },
      });

    // Determine next striker, non-striker, and bowler
    let nextStrikerId = activeInnings.strikerPlayerId;
    let nextNonStrikerId = activeInnings.nonStrikerPlayerId;
    let nextBowlerId = activeInnings.currentBowlerId;

    if (nextState.delivery.isWicket && !nextState.inningsEnded) {
      const statsRows = await tx
        .select({
          playerId: playerInningsStats.playerId,
          isOut: playerInningsStats.isOut,
        })
        .from(playerInningsStats)
        .where(eq(playerInningsStats.inningsId, activeInnings.id));
      const outIds = new Set(statsRows.filter((s) => s.isOut).map((s) => s.playerId));
      outIds.add(activeInnings.strikerPlayerId);

      const squad = await tx
        .select()
        .from(players)
        .where(eq(players.teamId, activeInnings.battingTeamId))
        .orderBy(asc(players.battingOrder));

      const incoming = squad.find(
        (p) => p.id !== activeInnings.nonStrikerPlayerId && !outIds.has(p.id),
      );
      if (incoming) {
        nextStrikerId = incoming.id;
        await tx
          .insert(playerInningsStats)
          .values({
            inningsId: activeInnings.id,
            matchId: matchRow.id,
            cycleNumber: matchRow.cycleNumber,
            inningsNumber: currentInningsNum,
            playerId: incoming.id,
          })
          .onConflictDoNothing();
      }
    }

    if (nextState.shouldSwapStrike) {
      const temp = nextStrikerId;
      nextStrikerId = nextNonStrikerId;
      nextNonStrikerId = temp;
    }

    if (nextState.shouldRotateBowler) {
      const bowlingPool = await getBowlingPool(tx, activeInnings.bowlingTeamId);
      const currIdx = bowlingPool.findIndex((p) => p.id === activeInnings.currentBowlerId);
      const nextBowler = bowlingPool[(currIdx + 1) % bowlingPool.length];
      if (nextBowler && nextBowler.id !== activeInnings.currentBowlerId) {
        nextBowlerId = nextBowler.id;
      } else {
        const fallback = bowlingPool.find((p) => p.id !== activeInnings.currentBowlerId);
        if (fallback) nextBowlerId = fallback.id;
      }
      await tx
        .insert(playerInningsStats)
        .values({
          inningsId: activeInnings.id,
          matchId: matchRow.id,
          cycleNumber: matchRow.cycleNumber,
          inningsNumber: currentInningsNum,
          playerId: nextBowlerId,
        })
        .onConflictDoNothing();
    }

    await tx
      .update(innings)
      .set({
        totalRuns: nextState.nextTotalRuns,
        wickets: nextState.nextWickets,
        legalBalls: nextState.nextLegalBalls,
        extras: nextState.nextExtras,
        strikerPlayerId: nextStrikerId,
        nonStrikerPlayerId: nextNonStrikerId,
        currentBowlerId: nextBowlerId,
        status: nextState.inningsEnded ? 'completed' : 'in_progress',
        completedAt: nextState.inningsEnded ? new Date() : null,
      })
      .where(eq(innings.id, activeInnings.id));

    let settledPredictionsCount = 0;
    if (nextState.overCompleted || nextState.inningsEnded) {
      settledPredictionsCount = await settleCompletedOverPredictions({
        tx,
        matchId: matchRow.id,
        cycleNumber: matchRow.cycleNumber,
        inningsId: activeInnings.id,
        inningsNumber: currentInningsNum,
        overNumber: nextState.overNumber,
      });
    }

    if (nextState.inningsEnded) {
      await voidUnstartedOverPredictions({
        tx,
        matchId: matchRow.id,
        cycleNumber: matchRow.cycleNumber,
        inningsNumber: currentInningsNum,
        lastPlayedOver: nextState.overNumber,
      });

      const inningsStats = await tx
        .select({
          playerName: players.name,
          runsScored: playerInningsStats.runsScored,
          ballsFaced: playerInningsStats.ballsFaced,
          fours: playerInningsStats.fours,
          sixes: playerInningsStats.sixes,
          oversBowledBalls: playerInningsStats.oversBowledBalls,
          runsConceded: playerInningsStats.runsConceded,
          wicketsTaken: playerInningsStats.wicketsTaken,
        })
        .from(playerInningsStats)
        .innerJoin(players, eq(players.id, playerInningsStats.playerId))
        .where(eq(playerInningsStats.inningsId, activeInnings.id));

      const topBatter = [...inningsStats].sort((a, b) => b.runsScored - a.runsScored)[0] ?? null;
      const topBowler =
        [...inningsStats]
          .filter((s) => s.oversBowledBalls > 0)
          .sort((a, b) => b.wicketsTaken - a.wicketsTaken || a.runsConceded - b.runsConceded)[0] ??
        null;

      await tx
        .insert(inningsSummaries)
        .values({
          matchId: matchRow.id,
          cycleNumber: matchRow.cycleNumber,
          inningsNumber: currentInningsNum,
          status: 'pending',
          groundedStatsJson: {
            battingTeamId: activeInnings.battingTeamId,
            totalRuns: nextState.nextTotalRuns,
            wickets: nextState.nextWickets,
            overs: nextState.oversDisplay,
            runRate: nextState.runRateAfter,
            extras: nextState.nextExtras,
            topBatter,
            topBowler,
          },
        })
        .onConflictDoNothing();
    }

    // Match state transitions
    if (nextState.inningsEnded && currentInningsNum === 1) {
      await tx
        .update(matches)
        .set({
          lastSeq: nextSeq,
          currentInnings: 2,
          targetRuns: nextState.nextTotalRuns + 1,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, matchRow.id));

      await createFreshInnings({
        tx,
        matchId: matchRow.id,
        cycleNumber: matchRow.cycleNumber,
        inningsNumber: 2,
        battingTeamId: matchRow.teamBId,
        bowlingTeamId: matchRow.teamAId,
      });
    } else if (nextState.matchEnded) {
      const target = matchRow.targetRuns ?? 0;
      const teamAShort = await getTeamShortName(tx, matchRow.teamAId);
      const teamBShort = await getTeamShortName(tx, matchRow.teamBId);

      let winnerTeamId: string | null = null;
      let resultText = 'Match Tied';
      if (nextState.nextTotalRuns >= target) {
        winnerTeamId = matchRow.teamBId;
        const wicketsMargin = matchRow.wicketsLimit - nextState.nextWickets;
        resultText = `${teamBShort} won by ${wicketsMargin} wicket${wicketsMargin === 1 ? '' : 's'}`;
      } else if (nextState.nextTotalRuns < target - 1) {
        winnerTeamId = matchRow.teamAId;
        const runsMargin = target - 1 - nextState.nextTotalRuns;
        resultText = `${teamAShort} won by ${runsMargin} run${runsMargin === 1 ? '' : 's'}`;
      }

      await tx
        .update(matches)
        .set({
          lastSeq: nextSeq,
          status: 'completed',
          winnerTeamId,
          resultText,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, matchRow.id));
    } else {
      await tx
        .update(matches)
        .set({
          lastSeq: nextSeq,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, matchRow.id));
    }

    const ballEvent: BallWireEvent = {
      type: 'ball',
      seq: nextSeq,
      matchId: matchRow.id,
      cycleNumber: matchRow.cycleNumber,
      innings: currentInningsNum,
      over: nextState.overNumber,
      ballInOver: nextState.ballInOver,
      overs: nextState.oversDisplay,
      runs: nextState.delivery.runsTotal,
      batterRuns: nextState.delivery.runsBatter,
      extras: nextState.delivery.runsExtras,
      extraType: nextState.delivery.extraType,
      isLegal: nextState.delivery.isLegal,
      isWicket: nextState.delivery.isWicket,
      wicketType: nextState.delivery.wicketType,
      batterName,
      bowlerName,
      score: nextState.nextTotalRuns,
      wickets: nextState.nextWickets,
      runRate: nextState.runRateAfter,
      commentary: null,
      commentaryStatus: 'pending',
      createdAt: insertedBall.createdAt.toISOString(),
    };

    const outboxToInsert: Array<{
      matchId: string;
      eventType: string;
      seq: number | null;
      payloadJson: Record<string, unknown>;
    }> = [
      {
        matchId: matchRow.id,
        eventType: 'ball',
        seq: nextSeq,
        payloadJson: ballEvent as unknown as Record<string, unknown>,
      },
    ];

    if (settledPredictionsCount > 0) {
      outboxToInsert.push({
        matchId: matchRow.id,
        eventType: 'leaderboard_update',
        seq: nextSeq,
        payloadJson: {
          type: 'leaderboard_update',
          matchId: matchRow.id,
          cycleNumber: matchRow.cycleNumber,
          innings: currentInningsNum,
          over: nextState.overNumber,
        },
      });
    }

    if (nextState.inningsEnded) {
      outboxToInsert.push({
        matchId: matchRow.id,
        eventType: 'innings_ended',
        seq: nextSeq,
        payloadJson: {
          matchId: matchRow.id,
          cycleNumber: matchRow.cycleNumber,
          inningsNumber: currentInningsNum,
        },
      });
    }

    if (nextState.delivery.isWicket) {
      outboxToInsert.push({
        matchId: matchRow.id,
        eventType: 'wicket_push',
        seq: nextSeq,
        payloadJson: {
          matchId: matchRow.id,
          seq: nextSeq,
          batterName,
          bowlerName,
          wicketType: nextState.delivery.wicketType,
          score: nextState.nextTotalRuns,
          wickets: nextState.nextWickets,
          overs: nextState.oversDisplay,
        },
      });
    }

    const insertedOutbox = await tx
      .insert(outboxEvents)
      .values(outboxToInsert)
      .returning({ id: outboxEvents.id });

    return {
      ballId: insertedBall.id,
      ballEvent,
      outboxEventIds: insertedOutbox.map((o) => o.id),
      settledPredictionsCount,
      overCompleted: nextState.overCompleted,
      inningsEnded: nextState.inningsEnded,
      matchEnded: nextState.matchEnded,
      cycleNumber: matchRow.cycleNumber,
      inningsNumber: currentInningsNum,
    };
  });
}
