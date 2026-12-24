import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import {
  calculateRunRate,
  computeNextBallState,
  computeNextPredictableTarget,
  deliveryInputSchema,
  formatOversDisplay,
  getRunsBucket,
  resolveOversForFormat,
  scorePrediction,
} from '@krikbuzz/shared';
import { createDbConnection, type DbConnection } from '../apps/api/src/db/client.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import {
  balls,
  inningsSummaries,
  leaderboardEntries,
  matches,
  outboxEvents,
  predictionResults,
  predictions,
  users,
} from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';
import { bowlDelivery } from '../apps/api/src/engine/matchEngine.js';
import { createRedisClient } from '../apps/api/src/lib/redis.js';
import { DemoSimulator } from '../apps/api/src/simulator/demoSimulator.js';
import { loadEnv } from '../apps/api/src/config/env.js';

describe('Phase 4 Multi-Format Cricket Engine, Outbox & Simulator Verification', () => {
  let conn: DbConnection;
  const runId = Date.now();
  const createdMatchIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await runMigrations();
    conn = createDbConnection();
    await seedDatabase(conn.db);
  });

  afterAll(async () => {
    for (const matchId of createdMatchIds) {
      await conn.db.delete(matches).where(eq(matches.id, matchId));
    }
    for (const userId of createdUserIds) {
      await conn.db.delete(users).where(eq(users.id, userId));
    }
    await conn.close();
  });

  it('supports all cricket formats (T5, T10, T20, ODI, CUSTOM) and accurate legal-ball math', () => {
    expect(resolveOversForFormat('T5')).toBe(5);
    expect(resolveOversForFormat('T10')).toBe(10);
    expect(resolveOversForFormat('T20')).toBe(20);
    expect(resolveOversForFormat('ODI')).toBe(50);
    expect(resolveOversForFormat('CUSTOM', 16)).toBe(16);

    expect(formatOversDisplay(0)).toBe('0.0');
    expect(formatOversDisplay(5)).toBe('0.5');
    expect(formatOversDisplay(6)).toBe('1.0');
    expect(formatOversDisplay(119)).toBe('19.5');
    expect(calculateRunRate(36, 18)).toBe(12);

    // Pre-increment over attribution: legalBalls = 5 (6th legal ball of Over 1)
    const sixthLegal = computeNextBallState(
      {
        oversPerInnings: 20,
        wicketsLimit: 10,
        inningsNumber: 1,
        targetRuns: null,
        totalRuns: 8,
        wickets: 0,
        legalBalls: 5,
        extras: 0,
        deliveriesInCurrentOver: 5,
      },
      { runs: 4, extraType: 'none', isWicket: false },
    );
    expect(sixthLegal.overNumber).toBe(1);
    expect(sixthLegal.ballInOver).toBe(6);
    expect(sixthLegal.oversDisplay).toBe('1.0');
    expect(sixthLegal.overCompleted).toBe(true);

    // Opening wide of Over 2 (legalBalls = 6 -> over 2, oversDisplay remains '1.0')
    const wideStartOver2 = computeNextBallState(
      {
        oversPerInnings: 20,
        wicketsLimit: 10,
        inningsNumber: 1,
        targetRuns: null,
        totalRuns: 12,
        wickets: 0,
        legalBalls: 6,
        extras: 0,
        deliveriesInCurrentOver: 0,
      },
      { runs: 0, extraType: 'wide', isWicket: false },
    );
    expect(wideStartOver2.overNumber).toBe(2);
    expect(wideStartOver2.ballInOver).toBe(1);
    expect(wideStartOver2.oversDisplay).toBe('1.0');
    expect(wideStartOver2.delivery.isLegal).toBe(false);
    expect(wideStartOver2.delivery.runsTotal).toBe(1);
    expect(wideStartOver2.delivery.runsBatter).toBe(0);

    // ODI 50-over ending & T20 2nd-innings immediate target chase
    const odiEnd = computeNextBallState(
      {
        oversPerInnings: 50,
        wicketsLimit: 10,
        inningsNumber: 1,
        targetRuns: null,
        totalRuns: 310,
        wickets: 6,
        legalBalls: 299,
        extras: 10,
        deliveriesInCurrentOver: 5,
      },
      { runs: 6, extraType: 'none', isWicket: false },
    );
    expect(odiEnd.oversDisplay).toBe('50.0');
    expect(odiEnd.inningsEnded).toBe(true);

    const chaseWin = computeNextBallState(
      {
        oversPerInnings: 20,
        wicketsLimit: 10,
        inningsNumber: 2,
        targetRuns: 150,
        totalRuns: 147,
        wickets: 3,
        legalBalls: 100,
        extras: 5,
        deliveriesInCurrentOver: 4,
      },
      { runs: 4, extraType: 'none', isWicket: false },
    );
    expect(chaseWin.targetReached).toBe(true);
    expect(chaseWin.inningsEnded).toBe(true);
    expect(chaseWin.matchEnded).toBe(true);

    // Reject invalid cricket delivery combos and client seq
    expect(deliveryInputSchema.safeParse({ seq: 5 }).success).toBe(false);
    expect(
      deliveryInputSchema.safeParse({ extraType: 'wide', isWicket: true, wicketType: 'bowled' })
        .success,
    ).toBe(false);
    expect(
      deliveryInputSchema.safeParse({ extraType: 'none', isWicket: true, runs: 2 }).success,
    ).toBe(false);

    // Prediction bucket & scoring checks
    expect(getRunsBucket(0)).toBe('0-5');
    expect(getRunsBucket(5)).toBe('0-5');
    expect(getRunsBucket(6)).toBe('6-10');
    expect(getRunsBucket(10)).toBe('6-10');
    expect(getRunsBucket(11)).toBe('11+');
    expect(scorePrediction('0-5', '0-5')).toEqual({ points: 10, outcome: 'exact' });
    expect(scorePrediction('0-5', '6-10')).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePrediction('0-5', '11+')).toEqual({ points: 0, outcome: 'miss' });
    expect(
      computeNextPredictableTarget({
        matchStatus: 'live',
        oversPerInnings: 5,
        currentInnings: 1,
        currentInningsLegalBalls: 24,
        currentOverStarted: true,
      }),
    ).toEqual({ innings: 2, over: 1 });
  });

  it('allocates gapless monotonic seq under 10 concurrent bowlDelivery calls and records outbox events', async () => {
    const matchId = `conc-t20-${runId}`;
    createdMatchIds.push(matchId);

    const [t20Match] = await conn.db
      .insert(matches)
      .values({
        id: matchId,
        title: 'Concurrency T20 Test',
        format: 'T20',
        oversPerInnings: 20,
        teamAId: 'ind',
        teamBId: 'eng',
        status: 'live',
        isContinuousDemo: false,
      })
      .returning();
    expect(t20Match).toBeDefined();

    // Initialize innings 1 using seed helper logic via match row + players
    const indPlayers = await conn.db.query.players.findMany({
      where: (p, { eq: eqFn }) => eqFn(p.teamId, 'ind'),
      orderBy: (p, { asc: ascFn }) => ascFn(p.battingOrder),
    });
    const engPlayers = await conn.db.query.players.findMany({
      where: (p, { eq: eqFn }) => eqFn(p.teamId, 'eng'),
      orderBy: (p, { asc: ascFn }) => ascFn(p.battingOrder),
    });
    const { innings } = await import('../apps/api/src/db/schema.js');
    await conn.db.insert(innings).values({
      matchId,
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeamId: 'ind',
      bowlingTeamId: 'eng',
      strikerPlayerId: indPlayers[0]!.id,
      nonStrikerPlayerId: indPlayers[1]!.id,
      currentBowlerId: engPlayers[10]!.id,
      status: 'in_progress',
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        bowlDelivery(conn.db, matchId, { runs: 1, extraType: 'none', isWicket: false }, 'admin'),
      ),
    );

    const seqs = results.map((r) => r.ballEvent.seq).sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const storedBalls = await conn.db
      .select()
      .from(balls)
      .where(eq(balls.matchId, matchId))
      .orderBy(asc(balls.seq));
    expect(storedBalls).toHaveLength(10);
    expect(storedBalls[9]?.oversDisplay).toBe('1.4');

    const storedOutbox = await conn.db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.matchId, matchId));
    expect(storedOutbox).toHaveLength(10);
  });

  it('plays through a continuous 2-over match, settles & voids predictions, loops cycle with monotonic seq', async () => {
    const matchId = `loop-test-${runId}`;
    createdMatchIds.push(matchId);

    const [fan] = await conn.db
      .insert(users)
      .values({
        email: `pred-fan-${runId}@example.com`,
        passwordHash: '$argon2id$test',
        name: 'Pred Fan',
        role: 'fan',
      })
      .returning();
    createdUserIds.push(fan!.id);

    await conn.db.insert(matches).values({
      id: matchId,
      title: 'Continuous 2-Over Loop Test',
      format: 'CUSTOM',
      oversPerInnings: 2,
      wicketsLimit: 10,
      teamAId: 'ind',
      teamBId: 'sa',
      status: 'live',
      isContinuousDemo: true,
      cycleNumber: 1,
      currentInnings: 1,
      lastSeq: 0,
    });

    const indPlayers = await conn.db.query.players.findMany({
      where: (p, { eq: eqFn }) => eqFn(p.teamId, 'ind'),
      orderBy: (p, { asc: ascFn }) => ascFn(p.battingOrder),
    });
    const saPlayers = await conn.db.query.players.findMany({
      where: (p, { eq: eqFn }) => eqFn(p.teamId, 'sa'),
      orderBy: (p, { asc: ascFn }) => ascFn(p.battingOrder),
    });
    const { innings } = await import('../apps/api/src/db/schema.js');
    await conn.db.insert(innings).values({
      matchId,
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeamId: 'ind',
      bowlingTeamId: 'sa',
      strikerPlayerId: indPlayers[0]!.id,
      nonStrikerPlayerId: indPlayers[1]!.id,
      currentBowlerId: saPlayers[10]!.id,
      status: 'in_progress',
    });

    // Place prediction for Over 1 (exact 6-10) and Over 2 (will be voided if innings ends early in Over 1? Let's bowl 12 balls for Over 1 & Over 2, and void test on Innings 2!)
    await conn.db.insert(predictions).values([
      {
        userId: fan!.id,
        matchId,
        cycleNumber: 1,
        inningsNumber: 1,
        overNumber: 1,
        bucket: '6-10', // Over 1 will score 6 singles -> exact (+10 pts)
      },
      {
        userId: fan!.id,
        matchId,
        cycleNumber: 1,
        inningsNumber: 2,
        overNumber: 1,
        bucket: '0-5', // Over 1 of Innings 2 will score 12 -> adjacent? No, 0-5 vs 11+ = miss (0 pts)
      },
      {
        userId: fan!.id,
        matchId,
        cycleNumber: 1,
        inningsNumber: 2,
        overNumber: 2,
        bucket: '6-10', // Will be voided because target (13) is chased in Over 1!
      },
    ]);

    // Innings 1 Over 1: 6 singles (6 runs -> '6-10')
    for (let i = 0; i < 6; i++) {
      await bowlDelivery(conn.db, matchId, { runs: 1, extraType: 'none', isWicket: false });
    }
    // Innings 1 Over 2: 6 singles (total 12 -> target = 13)
    let inn1EndResult = null;
    for (let i = 0; i < 6; i++) {
      inn1EndResult = await bowlDelivery(conn.db, matchId, {
        runs: 1,
        extraType: 'none',
        isWicket: false,
      });
    }
    expect(inn1EndResult?.inningsEnded).toBe(true);

    // Innings 2 Over 1: 3 fours = 12, then 1 four = 16 -> chases target 13 in 4 balls!
    for (let i = 0; i < 3; i++) {
      await bowlDelivery(conn.db, matchId, { runs: 4, extraType: 'none', isWicket: false });
    }
    const winBall = await bowlDelivery(conn.db, matchId, {
      runs: 4,
      extraType: 'none',
      isWicket: false,
    });
    expect(winBall.matchEnded).toBe(true);
    expect(winBall.ballEvent.seq).toBe(16);

    const [completedMatch] = await conn.db.select().from(matches).where(eq(matches.id, matchId));
    expect(completedMatch?.status).toBe('completed');
    expect(completedMatch?.winnerTeamId).toBe('sa');
    expect(completedMatch?.resultText).toContain('SA won by');

    // Check G2 summaries pending rows created for both innings
    const summaryRows = await conn.db
      .select()
      .from(inningsSummaries)
      .where(eq(inningsSummaries.matchId, matchId));
    expect(summaryRows).toHaveLength(2);

    // Check leaderboard & prediction settlements (10 pts exact, 0 miss, 0 void)
    const [lb] = await conn.db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.matchId, matchId));
    expect(lb?.totalPoints).toBe(10);
    expect(lb?.exactHits).toBe(1);
    expect(lb?.predictionsCount).toBe(2); // Voided over 2 not counted as played prediction

    const settledRows = await conn.db
      .select()
      .from(predictionResults)
      .where(eq(predictionResults.matchId, matchId));
    const voided = settledRows.find((r) => r.overNumber === 2 && r.inningsNumber === 2);
    expect(voided?.outcome).toBe('void');

    // Next tick automatically resets to Cycle 2 and keeps seq strictly monotonic (seq = 17)!
    const cycle2Ball1 = await bowlDelivery(conn.db, matchId, {
      runs: 2,
      extraType: 'none',
      isWicket: false,
    });
    expect(cycle2Ball1.cycleNumber).toBe(2);
    expect(cycle2Ball1.inningsNumber).toBe(1);
    expect(cycle2Ball1.ballEvent.seq).toBe(17);
    expect(cycle2Ball1.ballEvent.score).toBe(2);
  });

  it('enforces single-leader Redis distributed lock across two DemoSimulator instances', async () => {
    const env = loadEnv();
    const redis = createRedisClient(env.REDIS_URL);
    const lockKey = `lock:test:simulator:${runId}`;

    const sim1 = new DemoSimulator({
      db: conn.db,
      redis,
      intervalMs: 2500,
      lockKey,
      leaseMs: 5000,
    });
    const sim2 = new DemoSimulator({
      db: conn.db,
      redis,
      intervalMs: 2500,
      lockKey,
      leaseMs: 5000,
    });

    try {
      const won1 = await sim1.tryAcquireOrRenewLeadership();
      const won2 = await sim2.tryAcquireOrRenewLeadership();
      expect(won1).toBe(true);
      expect(won2).toBe(false);

      // Stand-by simulator cannot bowl while sim1 holds lock
      const res2 = await sim2.runSingleTick();
      expect(res2).toBeNull();

      await sim1.stop();
      // Once sim1 releases lock, sim2 cleanly takes over leadership
      const takeover = await sim2.tryAcquireOrRenewLeadership();
      expect(takeover).toBe(true);
    } finally {
      await sim1.stop();
      await sim2.stop();
      await redis.del(lockKey);
      await redis.quit();
    }
  });
});
