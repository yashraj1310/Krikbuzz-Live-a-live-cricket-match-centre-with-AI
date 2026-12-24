import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { WebSocket } from 'ws';
import { buildApp, type BuiltApp } from '../apps/api/src/app.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { matches, users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';

interface WsBallMessage {
  type: string;
  seq?: number;
  runs?: number;
  matchId?: string;
}

function connectWs(
  url: string,
  headers?: Record<string, string>,
): Promise<{ ws: WebSocket; messages: WsBallMessage[] }> {
  return new Promise((resolve, reject) => {
    const messages: WsBallMessage[] = [];
    const ws = new WebSocket(url, headers ? { headers } : undefined);

    ws.on('message', (data) => {
      try {
        const text = typeof data === 'string' ? data : Buffer.from(data as Buffer).toString('utf8');
        messages.push(JSON.parse(text) as WsBallMessage);
      } catch {
        // Ignore parse failure in test buffer
      }
    });

    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', (err) => reject(err));
  });
}

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 5000,
  stepMs = 15,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

describe('Phase 5 Match/Simulate APIs, Reconnect Replay & 50-Client Redis Pub/Sub Hub', () => {
  let serverA: BuiltApp;
  let serverB: BuiltApp;
  let baseUrlA: string;
  let wsUrlA: string;
  let wsUrlB: string;
  let adminToken: string;
  let fanToken: string;
  const runId = Date.now();
  const createdMatchIds: string[] = [];
  const createdEmails: string[] = [];

  beforeAll(async () => {
    await runMigrations();

    serverA = await buildApp({
      logger: false,
      enableSimulator: false,
      enableOutboxSweeper: true,
      authRateLimitOverride: {
        maxRequests: 100,
        windowMs: 60_000,
        keyPrefix: `rl:p5a:${runId}`,
      },
    });
    await seedDatabase(serverA.dbConn.db, serverA.env);

    serverB = await buildApp({
      logger: false,
      dbConn: serverA.dbConn,
      enableSimulator: false,
      enableOutboxSweeper: false,
      authRateLimitOverride: {
        maxRequests: 100,
        windowMs: 60_000,
        keyPrefix: `rl:p5b:${runId}`,
      },
    });

    const addrA = await serverA.app.listen({ host: '127.0.0.1', port: 0 });
    const addrB = await serverB.app.listen({ host: '127.0.0.1', port: 0 });
    baseUrlA = addrA;
    wsUrlA = addrA.replace(/^http/, 'ws');
    wsUrlB = addrB.replace(/^http/, 'ws');

    const adminLoginRes = await serverA.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: serverA.env.ADMIN_EMAIL,
        password: serverA.env.ADMIN_PASSWORD,
      },
    });
    adminToken = adminLoginRes.json<{ token: string }>().token;

    const fanEmail = `ws-fan-${runId}@example.com`;
    createdEmails.push(fanEmail);
    const fanSignupRes = await serverA.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: fanEmail, password: 'FanPassword123!', name: 'WS Fan' },
    });
    fanToken = fanSignupRes.json<{ token: string }>().token;
  });

  afterAll(async () => {
    for (const mId of createdMatchIds) {
      await serverA.dbConn.db.delete(matches).where(eq(matches.id, mId));
    }
    if (createdEmails.length > 0) {
      await serverA.dbConn.db.delete(users).where(inArray(users.email, createdEmails));
    }
    const keys = await serverA.redis.keys(`rl:p5*${runId}*`);
    if (keys.length > 0) {
      await serverA.redis.del(...keys);
    }
    await serverB.close();
    await serverA.close();
  });

  it('serves match list, full scorecard, balls?since, and enforces admin RBAC + format rules on /simulate', async () => {
    const listRes = await serverA.app.inject({ method: 'GET', url: '/api/matches' });
    expect(listRes.statusCode).toBe(200);
    const matchesData = listRes.json<{
      matches: Array<{ id: string; format: string; oversPerInnings: number }>;
    }>().matches;
    const demo = matchesData.find((m) => m.id === 'demo');
    expect(demo?.format).toBe('T5');
    expect(demo?.oversPerInnings).toBe(5);

    const matchId = `p5-t20-${runId}`;
    createdMatchIds.push(matchId);

    // Non-admin cannot create match or simulate
    expect(
      (
        await serverA.app.inject({
          method: 'POST',
          url: '/api/admin/matches',
          headers: { authorization: `Bearer ${fanToken}` },
          payload: {
            id: matchId,
            title: 'India vs England T20',
            format: 'T20',
            teamAId: 'ind',
            teamBId: 'eng',
          },
        })
      ).statusCode,
    ).toBe(403);

    const createMatchRes = await serverA.app.inject({
      method: 'POST',
      url: '/api/admin/matches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        id: matchId,
        title: 'India vs England T20',
        format: 'T20',
        teamAId: 'ind',
        teamBId: 'eng',
      },
    });
    expect(createMatchRes.statusCode).toBe(201);
    expect(
      createMatchRes.json<{ match: { format: string; oversPerInnings: number } }>().match
        .oversPerInnings,
    ).toBe(20);

    // Simulate auth checks
    expect(
      (await serverA.app.inject({ method: 'POST', url: `/api/matches/${matchId}/simulate` }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await serverA.app.inject({
          method: 'POST',
          url: `/api/matches/${matchId}/simulate`,
          headers: { authorization: `Bearer ${fanToken}` },
        })
      ).statusCode,
    ).toBe(403);

    // Empty JSON POST with Content-Type: application/json succeeds cleanly
    const sim1 = await fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
    });
    expect(sim1.status).toBe(201);
    const sim1Json = (await sim1.json()) as { ball: { seq: number } };
    expect(sim1Json.ball.seq).toBe(1);

    // Explicit delivery override succeeds; client seq rejected (400)
    const sim2 = await serverA.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/simulate`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { runs: 6, extraType: 'none', isWicket: false },
    });
    expect(sim2.statusCode).toBe(201);
    expect(sim2.json<{ ball: { seq: number; runs: number } }>().ball).toMatchObject({
      seq: 2,
      runs: 6,
    });

    const badSeq = await serverA.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/simulate`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { seq: 99, runs: 1 },
    });
    expect(badSeq.statusCode).toBe(400);

    // GET /balls?since=1 returns only seq=2
    const ballsSince1 = await serverA.app.inject({
      method: 'GET',
      url: `/api/matches/${matchId}/balls?since=1`,
    });
    expect(ballsSince1.statusCode).toBe(200);
    expect(ballsSince1.json<{ balls: Array<{ seq: number }> }>().balls.map((b) => b.seq)).toEqual([
      2,
    ]);

    // Invalid since=-1 returns 400
    expect(
      (
        await serverA.app.inject({
          method: 'GET',
          url: `/api/matches/${matchId}/balls?since=-1`,
        })
      ).statusCode,
    ).toBe(400);

    // Full scorecard works
    const scorecardRes = await serverA.app.inject({
      method: 'GET',
      url: `/api/matches/${matchId}`,
    });
    expect(scorecardRes.statusCode).toBe(200);
    expect(scorecardRes.json<{ innings: unknown[] }>().innings).toHaveLength(1);
  });

  it('delivers balls to 50 simultaneous WebSocket clients under 1 second with 0 gaps or duplicates', async () => {
    const matchId = `p5-load50-${runId}`;
    createdMatchIds.push(matchId);

    await serverA.app.inject({
      method: 'POST',
      url: '/api/admin/matches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        id: matchId,
        title: '50-Client Load Test',
        format: 'T10',
        teamAId: 'ind',
        teamBId: 'aus',
      },
    });

    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectWs(`${wsUrlA}/ws?matchId=${matchId}`)),
    );

    try {
      // Wait for all 50 snapshot frames
      await waitForCondition(() =>
        clients.every((c) => c.messages.some((m) => m.type === 'snapshot')),
      );

      const allLatenciesMs: number[] = [];

      for (let seq = 1; seq <= 5; seq++) {
        const sentAt = performance.now();
        const arrivalTimes = new Map<number, number>();

        clients.forEach((client, idx) => {
          const handler = (raw: unknown) => {
            try {
              const txt =
                typeof raw === 'string' ? raw : Buffer.from(raw as Buffer).toString('utf8');
              const parsed = JSON.parse(txt) as WsBallMessage;
              if (parsed.type === 'ball' && parsed.seq === seq && !arrivalTimes.has(idx)) {
                arrivalTimes.set(idx, performance.now() - sentAt);
                client.ws.off('message', handler);
              }
            } catch {
              // Ignore
            }
          };
          client.ws.on('message', handler);
        });

        const simRes = await fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${adminToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ runs: seq % 2 === 0 ? 4 : 1 }),
        });
        expect(simRes.status).toBe(201);

        await waitForCondition(() => arrivalTimes.size === 50, 3000, 5);
        allLatenciesMs.push(...arrivalTimes.values());
      }

      allLatenciesMs.sort((a, b) => a - b);
      const p50 = allLatenciesMs[Math.floor(allLatenciesMs.length * 0.5)] ?? 0;
      const p95 = allLatenciesMs[Math.floor(allLatenciesMs.length * 0.95)] ?? 0;
      const p99 = allLatenciesMs[Math.floor(allLatenciesMs.length * 0.99)] ?? 0;
      const maxMs = allLatenciesMs[allLatenciesMs.length - 1] ?? 0;
      console.log(
        `[50-Client WS Benchmark] deliveries=250 P50=${p50.toFixed(1)}ms P95=${p95.toFixed(1)}ms P99=${p99.toFixed(1)}ms Max=${maxMs.toFixed(1)}ms`,
      );

      expect(allLatenciesMs).toHaveLength(250);
      expect(p99).toBeLessThan(1000);
      expect(maxMs).toBeLessThan(1000);

      for (const client of clients) {
        const seqs = client.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
        expect(seqs).toEqual([1, 2, 3, 4, 5]);
      }
    } finally {
      await Promise.all(
        clients.map(
          (c) =>
            new Promise<void>((resolve) => {
              if (c.ws.readyState === WebSocket.CLOSED) {
                resolve();
                return;
              }
              c.ws.once('close', () => resolve());
              c.ws.close();
            }),
        ),
      );
    }
  });

  it('replays missed balls on reconnect in strict order with zero duplicates even when live ball arrives mid-replay', async () => {
    const matchId = `p5-replay-${runId}`;
    createdMatchIds.push(matchId);

    await serverA.app.inject({
      method: 'POST',
      url: '/api/admin/matches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        id: matchId,
        title: 'Reconnect Replay Test',
        format: 'T5',
        teamAId: 'ind',
        teamBId: 'sa',
      },
    });

    // Ball 1 while connected
    const client1 = await connectWs(`${wsUrlA}/ws?matchId=${matchId}`);
    await waitForCondition(() => client1.messages.some((m) => m.type === 'snapshot'));
    await fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ runs: 1 }),
    });
    await waitForCondition(() => client1.messages.some((m) => m.type === 'ball' && m.seq === 1));
    client1.ws.close();

    // Balls 2, 3, 4, 5 bowled while disconnected
    for (let i = 0; i < 4; i++) {
      await fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ runs: 2 }),
      });
    }

    // Reconnect with since=1 while firing Ball 6 concurrently during replay
    const [reconnected, sim6Res] = await Promise.all([
      connectWs(`${wsUrlA}/ws?matchId=${matchId}&since=1`),
      fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ runs: 4 }),
      }),
    ]);
    expect(sim6Res.status).toBe(201);

    // Also fire Ball 7 live afterwards
    await waitForCondition(() => reconnected.messages.filter((m) => m.type === 'ball').length >= 5);
    await fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ runs: 6 }),
    });
    await waitForCondition(() => reconnected.messages.filter((m) => m.type === 'ball').length >= 6);

    const receivedSeqs = reconnected.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(receivedSeqs).toEqual([2, 3, 4, 5, 6, 7]);
    reconnected.ws.close();
  });

  it('fans out balls across 2 backend instances via Redis Pub/Sub (G1) and enforces WS security', async () => {
    const matchId = `p5-pubsub-${runId}`;
    createdMatchIds.push(matchId);

    await serverA.app.inject({
      method: 'POST',
      url: '/api/admin/matches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        id: matchId,
        title: 'G1 Two-Instance PubSub Test',
        format: 'T5',
        teamAId: 'aus',
        teamBId: 'eng',
      },
    });

    const clientOnA = await connectWs(`${wsUrlA}/ws?matchId=${matchId}`);
    const clientOnB = await connectWs(`${wsUrlB}/ws?matchId=${matchId}`);
    await waitForCondition(
      () =>
        clientOnA.messages.some((m) => m.type === 'snapshot') &&
        clientOnB.messages.some((m) => m.type === 'snapshot'),
    );

    // Send malformed JSON over WS -> server must ignore safely without dropping connection
    clientOnA.ws.send('not-valid-json{{{');
    clientOnA.ws.send(JSON.stringify({ type: 'ping' }));
    await waitForCondition(() => clientOnA.messages.some((m) => m.type === 'pong'));

    // Simulate on instance A -> instance B client MUST receive via Redis Pub/Sub
    const simRes = await fetch(`${baseUrlA}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ runs: 4 }),
    });
    expect(simRes.status).toBe(201);

    await waitForCondition(
      () =>
        clientOnA.messages.some((m) => m.type === 'ball' && m.seq === 1) &&
        clientOnB.messages.some((m) => m.type === 'ball' && m.seq === 1),
    );

    clientOnA.ws.close();
    clientOnB.ws.close();

    // WS Security: disallowed browser Origin rejected; invalid Authorization header rejected; bad since rejected
    await expect(
      connectWs(`${wsUrlA}/ws?matchId=${matchId}`, { origin: 'https://evil.example.com' }),
    ).rejects.toThrow();
    await expect(
      connectWs(`${wsUrlA}/ws?matchId=${matchId}`, { authorization: 'Bearer invalid.jwt.token' }),
    ).rejects.toThrow();
    await expect(connectWs(`${wsUrlA}/ws?matchId=${matchId}&since=-2`)).rejects.toThrow();
  });
});
