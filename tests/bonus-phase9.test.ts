import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { buildApp, type BuiltApp } from '../apps/api/src/app.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { matches, pushSubscriptions, users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';
import type {
  PushSubscriptionTarget,
  PushTransport,
} from '../apps/api/src/services/pushService.js';

interface RecordedPushSend {
  endpoint: string;
  payload: Record<string, unknown>;
}

class MockPushTransport implements PushTransport {
  readonly sent: RecordedPushSend[] = [];
  readonly expiredEndpoints = new Set<string>();

  send(target: PushSubscriptionTarget, payloadJson: string): Promise<{ statusCode: number }> {
    if (this.expiredEndpoints.has(target.endpoint)) {
      return Promise.resolve({ statusCode: 410 });
    }
    this.sent.push({
      endpoint: target.endpoint,
      payload: JSON.parse(payloadJson) as Record<string, unknown>,
    });
    return Promise.resolve({ statusCode: 201 });
  }
}

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 5000,
  stepMs = 20,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

describe('Phase 9 Bonus Features: VAPID Wicket Push & PWA Assets', () => {
  let built: BuiltApp;
  const mockTransport = new MockPushTransport();
  let adminToken = '';
  let fanOneToken = '';
  let fanTwoToken = '';
  const runId = Date.now();
  const matchId = `push-test-${runId}`;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    await runMigrations();
    built = await buildApp({
      logger: false,
      enableSimulator: false,
      enableOutboxSweeper: true,
      enableAiWorkers: false,
      pushTransport: mockTransport,
      authRateLimitOverride: {
        maxRequests: 100,
        windowMs: 60_000,
        keyPrefix: `rl:p9:${runId}`,
      },
    });
    await seedDatabase(built.dbConn.db, built.env);

    const adminLogin = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: built.env.ADMIN_EMAIL,
        password: built.env.ADMIN_PASSWORD,
      },
    });
    adminToken = adminLogin.json<{ token: string }>().token;

    const email1 = `pushfan1.${runId}@krikbuzz.test`;
    const email2 = `pushfan2.${runId}@krikbuzz.test`;
    createdEmails.push(email1, email2);

    const signup1 = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: email1, password: 'Password123!', name: 'Push Fan One' },
    });
    fanOneToken = signup1.json<{ token: string }>().token;

    const signup2 = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: email2, password: 'Password123!', name: 'Push Fan Two' },
    });
    fanTwoToken = signup2.json<{ token: string }>().token;

    const createMatchRes = await built.app.inject({
      method: 'POST',
      url: '/api/admin/matches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        id: matchId,
        title: 'Push Notification Test Match',
        format: 'T5',
        teamAId: 'ind',
        teamBId: 'aus',
      },
    });
    expect(createMatchRes.statusCode).toBe(201);
  });

  afterAll(async () => {
    if (built) {
      await built.dbConn.db.delete(matches).where(eq(matches.id, matchId));
      await built.dbConn.db.delete(users).where(inArray(users.email, createdEmails));
      await built.close();
    }
  });

  it('exposes VAPID public key without leaking privateKey and enforces push subscription RBAC + HTTPS', async () => {
    const keyRes = await built.app.inject({
      method: 'GET',
      url: '/api/push/vapid-public-key',
    });
    expect(keyRes.statusCode).toBe(200);
    const keyBody = keyRes.json<{ enabled: boolean; publicKey: string | null }>();
    expect(keyBody.enabled).toBe(true);
    expect(JSON.stringify(keyBody)).not.toContain('privateKey');

    const unauthRes = await built.app.inject({
      method: 'POST',
      url: '/api/push/subscribe',
      payload: {
        matchId,
        subscription: {
          endpoint: 'https://push.example.test/sub-unauth',
          keys: { p256dh: 'B'.repeat(24), auth: 'A'.repeat(16) },
        },
      },
    });
    expect(unauthRes.statusCode).toBe(401);

    // Reject plaintext HTTP endpoint (SSRF mitigation)
    const httpEndpointRes = await built.app.inject({
      method: 'POST',
      url: '/api/push/subscribe',
      headers: { authorization: `Bearer ${fanOneToken}` },
      payload: {
        matchId,
        subscription: {
          endpoint: 'http://127.0.0.1:8080/internal-ssrf',
          keys: { p256dh: 'B'.repeat(24), auth: 'A'.repeat(16) },
        },
      },
    });
    expect(httpEndpointRes.statusCode).toBe(400);

    const activeEndpoint = `https://push.example.test/active-${runId}`;
    const expiredEndpoint = `https://push.example.test/expired-${runId}`;

    const subActive = await built.app.inject({
      method: 'POST',
      url: '/api/push/subscribe',
      headers: { authorization: `Bearer ${fanOneToken}` },
      payload: {
        matchId,
        subscription: {
          endpoint: activeEndpoint,
          keys: { p256dh: 'P'.repeat(32), auth: 'Q'.repeat(16) },
        },
      },
    });
    expect(subActive.statusCode).toBe(201);

    const subExpired = await built.app.inject({
      method: 'POST',
      url: '/api/push/subscribe',
      headers: { authorization: `Bearer ${fanTwoToken}` },
      payload: {
        matchId,
        subscription: {
          endpoint: expiredEndpoint,
          keys: { p256dh: 'R'.repeat(32), auth: 'S'.repeat(16) },
        },
      },
    });
    expect(subExpired.statusCode).toBe(201);

    // Fan 2 cannot unsubscribe Fan 1's endpoint
    const hijackDelete = await built.app.inject({
      method: 'DELETE',
      url: '/api/push/subscribe',
      headers: { authorization: `Bearer ${fanTwoToken}` },
      payload: { endpoint: activeEndpoint },
    });
    expect(hijackDelete.statusCode).toBe(200);
    expect(hijackDelete.json<{ unsubscribed: boolean }>().unsubscribed).toBe(false);
  });

  it('dispatches wicket push notifications on wickets only and prunes 410 expired subscriptions', async () => {
    const activeEndpoint = `https://push.example.test/active-${runId}`;
    const expiredEndpoint = `https://push.example.test/expired-${runId}`;
    mockTransport.expiredEndpoints.add(expiredEndpoint);
    mockTransport.sent.length = 0;

    // Non-wicket ball -> zero push notifications
    const boundaryRes = await built.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/simulate`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { runs: 4 },
    });
    expect(boundaryRes.statusCode).toBe(201);
    await new Promise((r) => setTimeout(r, 150));
    expect(mockTransport.sent.length).toBe(0);

    // Wicket ball -> triggers outbox wicket_push -> delivered to active subscription & prunes expired
    const wicketRes = await built.app.inject({
      method: 'POST',
      url: `/api/matches/${matchId}/simulate`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isWicket: true, wicketType: 'bowled', runs: 0 },
    });
    expect(wicketRes.statusCode).toBe(201);

    await waitForCondition(() => mockTransport.sent.length >= 1, 5000);
    expect(mockTransport.sent.length).toBe(1);
    expect(mockTransport.sent[0]?.endpoint).toBe(activeEndpoint);
    expect(String(mockTransport.sent[0]?.payload.title)).toContain('WICKET!');
    expect(mockTransport.sent[0]?.payload.url).toBe(`/match/${matchId}`);

    // Expired endpoint should be pruned from PostgreSQL
    let remainingCount = 1;
    const pruneDeadline = Date.now() + 5000;
    while (Date.now() < pruneDeadline) {
      const remaining = await built.dbConn.db
        .select()
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.endpoint, expiredEndpoint));
      remainingCount = remaining.length;
      if (remainingCount === 0) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(remainingCount).toBe(0);
  });

  it('provides valid PWA manifest, icons, and service worker handling push & API bypass', () => {
    const publicDir = path.resolve(process.cwd(), 'apps/web/public');
    const manifestPath = path.join(publicDir, 'manifest.webmanifest');
    const swPath = path.join(publicDir, 'sw.js');

    expect(fs.existsSync(manifestPath)).toBe(true);
    expect(fs.existsSync(swPath)).toBe(true);
    expect(fs.statSync(path.join(publicDir, 'icon.svg')).size).toBeGreaterThan(50);
    expect(fs.statSync(path.join(publicDir, 'icon-192.png')).size).toBeGreaterThan(200);
    expect(fs.statSync(path.join(publicDir, 'icon-512.png')).size).toBeGreaterThan(500);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.map((i) => i.src)).toContain('/icon-192.png');

    const swCode = fs.readFileSync(swPath, 'utf8');
    expect(swCode).toContain("addEventListener('push'");
    expect(swCode).toContain("addEventListener('notificationclick'");
    expect(swCode).toContain('/api/');
  });
});
