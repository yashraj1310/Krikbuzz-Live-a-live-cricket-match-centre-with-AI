import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { MockAIProvider } from '../apps/api/src/ai/mockProvider.js';
import { buildApp, type BuiltApp } from '../apps/api/src/app.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { matches, users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';

describe('Phase 4 Player Analytics & Conversational Grounded AI Assistant', () => {
  let built: BuiltApp;
  let adminToken = '';
  let fanOneToken = '';
  let fanTwoToken = '';
  const runId = Date.now();
  const matchId = `players-ai-${runId}`;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    await runMigrations();
    built = await buildApp({
      logger: false,
      enableSimulator: false,
      enableOutboxSweeper: false,
      enableAiWorkers: false,
      aiProvider: new MockAIProvider('none'),
      aiQuotaKeyPrefix: `ai:quota:p4p:${runId}`,
      askRateLimitPrefix: `rl:p4p-ask:${runId}`,
      authRateLimitOverride: {
        maxRequests: 100,
        windowMs: 60_000,
        keyPrefix: `rl:p4p-auth:${runId}`,
      },
    });
    await seedDatabase(built.dbConn.db, built.env);

    const adminLogin = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: built.env.ADMIN_EMAIL, password: built.env.ADMIN_PASSWORD },
    });
    adminToken = adminLogin.json<{ token: string }>().token;

    const email1 = `p4fan1.${runId}@example.com`;
    const email2 = `p4fan2.${runId}@example.com`;
    createdEmails.push(email1, email2);

    const s1 = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: email1, password: 'Password123!', name: 'Analytics Fan One' },
    });
    fanOneToken = s1.json<{ token: string }>().token;

    const s2 = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: email2, password: 'Password123!', name: 'Analytics Fan Two' },
    });
    fanTwoToken = s2.json<{ token: string }>().token;

    const createRes = await built.app.inject({
      method: 'POST',
      url: '/api/admin/matches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        id: matchId,
        title: 'Player Stats Verification T5',
        format: 'T5',
        teamAId: 'ind',
        teamBId: 'sa',
      },
    });
    expect(createRes.statusCode).toBe(201);

    // Simulate verified deliveries for R. Sharma (6+4=10) & wicket
    for (const payload of [
      { runs: 6 },
      { runs: 4 },
      { isWicket: true, wicketType: 'bowled', runs: 0 },
    ]) {
      const sim = await built.app.inject({
        method: 'POST',
        url: `/api/matches/${matchId}/simulate`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload,
      });
      expect(sim.statusCode).toBe(201);
    }
  });

  afterAll(async () => {
    await built.dbConn.db.delete(matches).where(eq(matches.id, matchId));
    if (createdEmails.length > 0) {
      await built.dbConn.db.delete(users).where(inArray(users.email, createdEmails));
    }
    await built.close();
  });

  it('searches players by query, team, role, and format without fabricating stats', async () => {
    const allRes = await built.app.inject({
      method: 'GET',
      url: '/api/players?limit=50',
    });
    expect(allRes.statusCode).toBe(200);
    const allBody = allRes.json<{
      players: Array<{ id: string; name: string; teamId: string; jerseyNumber: number | null }>;
      total: number;
    }>();
    expect(allBody.total).toBeGreaterThanOrEqual(44);

    const kohliSearch = await built.app.inject({
      method: 'GET',
      url: '/api/players?q=Kohli&teamId=ind',
    });
    expect(kohliSearch.statusCode).toBe(200);
    const kohliList = kohliSearch.json<{
      players: Array<{ id: string; name: string; jerseyNumber: number | null }>;
    }>().players;
    expect(kohliList.length).toBe(1);
    expect(kohliList[0]?.name).toBe('V. Kohli');
    expect(kohliList[0]?.jerseyNumber).toBe(18);

    const sharmaSearch = await built.app.inject({
      method: 'GET',
      url: '/api/players?q=Sharma&teamId=ind&format=T5',
    });
    const sharma = sharmaSearch.json<{
      players: Array<{ id: string; totalRuns: number }>;
    }>().players[0];
    expect(sharma).toBeDefined();
    expect(sharma?.totalRuns).toBeGreaterThanOrEqual(10);

    // Profile detail + comparison endpoint
    const profileRes = await built.app.inject({
      method: 'GET',
      url: `/api/players/${sharma?.id}`,
    });
    expect(profileRes.statusCode).toBe(200);
    const profileBody = profileRes.json<{
      player: {
        name: string;
        careerTotals: { runs: number; sixes: number };
        recentInnings: Array<{ matchId: string; runsScored: number }>;
        dataProvenanceNote: string;
      };
    }>();
    expect(profileBody.player.careerTotals.runs).toBeGreaterThanOrEqual(10);
    expect(profileBody.player.recentInnings.some((r) => r.matchId === matchId)).toBe(true);
    expect(profileBody.player.dataProvenanceNote).toContain('PostgreSQL');

    const compareRes = await built.app.inject({
      method: 'GET',
      url: `/api/players/compare?ids=${sharma?.id},${kohliList[0]?.id}`,
    });
    expect(compareRes.statusCode).toBe(200);
    expect(compareRes.json<{ players: unknown[] }>().players.length).toBe(2);

    // Specific match-scoped comparison strictly aggregates stats from the requested match
    const matchCompareRes = await built.app.inject({
      method: 'GET',
      url: `/api/players/compare?ids=${sharma?.id},${kohliList[0]?.id}&matchId=${matchId}`,
    });
    expect(matchCompareRes.statusCode).toBe(200);
    const matchCompareBody = matchCompareRes.json<{
      players: Array<{ id: string; careerTotals: { runs: number } }>;
      matchScope: { matchId: string } | null;
    }>();
    expect(matchCompareBody.matchScope?.matchId).toBe(matchId);
    const sharmaScoped = matchCompareBody.players.find((p) => p.id === sharma?.id);
    expect(sharmaScoped?.careerTotals.runs).toBe(10);

    // Nonexistent matchId rejected cleanly with 404
    const missingMatchCompare = await built.app.inject({
      method: 'GET',
      url: `/api/players/compare?ids=${sharma?.id},${kohliList[0]?.id}&matchId=nonexistent-match-99`,
    });
    expect(missingMatchCompare.statusCode).toBe(404);

    // Single ID rejected on compare
    const badCompare = await built.app.inject({
      method: 'GET',
      url: `/api/players/compare?ids=${sharma?.id}`,
    });
    expect(badCompare.statusCode).toBe(400);
  });

  it('persists AI Q&A conversations per user, enforces conversation IDOR protection, and supports SSE streaming', async () => {
    const ask1 = await built.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/ask`,
      headers: { authorization: `Bearer ${fanOneToken}` },
      payload: { question: 'How is R. Sharma performing?' },
    });
    expect(ask1.statusCode).toBe(200);
    const body1 = ask1.json<{ answer: string; conversationId?: string; grounded: boolean }>();
    expect(body1.grounded).toBe(true);
    expect(body1.answer).toContain('R. Sharma');
    expect(body1.answer).toContain('10');
    expect(body1.conversationId).toBeTruthy();

    // Streaming follow-up inside same conversation
    const streamRes = await built.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/ask/stream`,
      headers: { authorization: `Bearer ${fanOneToken}` },
      payload: {
        question: 'Who is the top scorer?',
        conversationId: body1.conversationId,
      },
    });
    expect(streamRes.statusCode).toBe(200);
    expect(streamRes.headers['content-type']).toContain('text/event-stream');
    expect(streamRes.body).toContain('"type":"chunk"');
    expect(streamRes.body).toContain('"type":"done"');

    // Conversation history shows 4 persisted messages (2 turns)
    const historyRes = await built.app.inject({
      method: 'GET',
      url: `/api/matches/${matchId}/ask/conversations`,
      headers: { authorization: `Bearer ${fanOneToken}` },
    });
    expect(historyRes.statusCode).toBe(200);
    const convs = historyRes.json<{
      conversations: Array<{ id: string; messages: Array<{ role: string }> }>;
    }>().conversations;
    expect(convs[0]?.messages.length).toBe(4);

    // IDOR check: Fan 2 cannot append to or delete Fan 1's conversation
    const idorAppend = await built.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/ask`,
      headers: { authorization: `Bearer ${fanTwoToken}` },
      payload: {
        question: 'Who is top scorer?',
        conversationId: body1.conversationId,
      },
    });
    expect(idorAppend.statusCode).toBe(404);

    const idorDelete = await built.app.inject({
      method: 'DELETE',
      url: `/api/matches/${matchId}/ask/conversations/${body1.conversationId}`,
      headers: { authorization: `Bearer ${fanTwoToken}` },
    });
    expect(idorDelete.statusCode).toBe(404);
  });
});
