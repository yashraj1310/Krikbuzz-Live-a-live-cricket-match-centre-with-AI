import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import { buildApp, type BuiltApp } from '../apps/api/src/app.js';
import { signAccessToken } from '../apps/api/src/auth/jwt.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';

describe('Phase 3 Auth, Health, RBAC & Security Verification', () => {
  let built: BuiltApp;
  const createdEmails: string[] = [];
  const runId = Date.now();

  beforeAll(async () => {
    await runMigrations();
    built = await buildApp({
      logger: false,
      authRateLimitOverride: {
        maxRequests: 50,
        windowMs: 60_000,
        keyPrefix: `rl:test-auth:${runId}`,
      },
    });
    await seedDatabase(built.dbConn.db, built.env);
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await built.dbConn.db.delete(users).where(inArray(users.email, createdEmails));
    }
    const keys = await built.redis.keys(`rl:test-auth*${runId}*`);
    if (keys.length > 0) {
      await built.redis.del(...keys);
    }
    await built.close();
  });

  it('returns { status: "ok" } on GET /api/health with db and redis checks', async () => {
    const res = await built.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ status: string; checks: { db: string; redis: string } }>();
    expect(body.status).toBe('ok');
    expect(body.checks.db).toBe('ok');
    expect(body.checks.redis).toBe('ok');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
  });

  it('enforces fan role on signup even if role="admin" is passed, normalizes email, and rejects duplicates', async () => {
    const mixedEmail = `  Fan.Phase3.${runId}@Example.COM  `;
    const normalizedEmail = `fan.phase3.${runId}@example.com`;
    createdEmails.push(normalizedEmail);

    const signupRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: mixedEmail,
        password: 'StrongPassword123!',
        name: '  Rohit Fan  ',
        role: 'admin', // Escalation attempt
      },
    });

    expect(signupRes.statusCode).toBe(201);
    const signupBody = signupRes.json<{
      token: string;
      user: { id: string; email: string; name: string; role: string; passwordHash?: string };
    }>();
    expect(typeof signupBody.token).toBe('string');
    expect(signupBody.token.length).toBeGreaterThan(20);
    expect(signupBody.user).toEqual({
      id: expect.any(String) as string,
      email: normalizedEmail,
      name: 'Rohit Fan',
      role: 'fan',
    });
    expect(signupBody.user.passwordHash).toBeUndefined();

    // Duplicate check (different case)
    const dupRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: normalizedEmail.toUpperCase(),
        password: 'AnotherStrongPassword123!',
        name: 'Dup Fan',
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // Validation check (short password)
    const badRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: `short-${runId}@example.com`,
        password: '123',
        name: 'Short Pw',
      },
    });
    expect(badRes.statusCode).toBe(400);
  });

  it('authenticates fan and seeded admin, rejects bad passwords and forged tokens, and enforces RBAC', async () => {
    const fanEmail = `rbac.fan.${runId}@example.com`;
    createdEmails.push(fanEmail);

    const signupRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: fanEmail,
        password: 'FanPassword123!',
        name: 'RBAC Fan',
      },
    });
    expect(signupRes.statusCode).toBe(201);

    const fanLogin = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: fanEmail,
        password: 'FanPassword123!',
      },
    });
    expect(fanLogin.statusCode).toBe(200);
    const fanToken = fanLogin.json<{ token: string }>().token;

    const badPass = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: fanEmail, password: 'WrongPassword!' },
    });
    expect(badPass.statusCode).toBe(401);

    const unknownEmail = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: `missing-${runId}@example.com`, password: 'FanPassword123!' },
    });
    expect(unknownEmail.statusCode).toBe(401);

    // /api/auth/me with valid fan token
    const meRes = await built.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${fanToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json<{ user: { role: string } }>().user.role).toBe('fan');

    // Unauthenticated & invalid tokens on admin route -> 401
    expect((await built.app.inject({ method: 'GET', url: '/api/admin/status' })).statusCode).toBe(
      401,
    );
    expect(
      (
        await built.app.inject({
          method: 'GET',
          url: '/api/admin/status',
          headers: { authorization: 'Bearer invalid.token.value' },
        })
      ).statusCode,
    ).toBe(401);

    // Token signed with wrong secret -> 401
    const forgedToken = signAccessToken(
      { id: '00000000-0000-4000-8000-000000000001', email: fanEmail, role: 'admin' },
      'wrong-secret-key-not-matching-server-secret-32chars',
      '1h',
    );
    expect(
      (
        await built.app.inject({
          method: 'GET',
          url: '/api/admin/status',
          headers: { authorization: `Bearer ${forgedToken}` },
        })
      ).statusCode,
    ).toBe(401);

    // Fan token on admin route -> 403 Forbidden
    const fanAdminRes = await built.app.inject({
      method: 'GET',
      url: '/api/admin/status',
      headers: { authorization: `Bearer ${fanToken}` },
    });
    expect(fanAdminRes.statusCode).toBe(403);

    // Real seeded admin login -> 200 on admin route
    const adminLogin = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: built.env.ADMIN_EMAIL,
        password: built.env.ADMIN_PASSWORD,
      },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminToken = adminLogin.json<{ token: string; user: { role: string } }>().token;
    expect(adminLogin.json<{ user: { role: string } }>().user.role).toBe('admin');

    const adminStatusRes = await built.app.inject({
      method: 'GET',
      url: '/api/admin/status',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminStatusRes.statusCode).toBe(200);
    expect(adminStatusRes.json<{ role: string }>().role).toBe('admin');
  });

  it('restricts CORS to allowed origins and rate-limits excessive login attempts (429)', async () => {
    const allowedOriginRes = await built.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(allowedOriginRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const blockedOriginRes = await built.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://evil-attacker.example.com' },
    });
    expect(blockedOriginRes.headers['access-control-allow-origin']).toBeUndefined();

    const rateLimitedApp = await buildApp({
      logger: false,
      dbConn: built.dbConn,
      redis: built.redis,
      authRateLimitOverride: {
        maxRequests: 2,
        windowMs: 10_000,
        keyPrefix: `rl:test-auth-limit:${runId}`,
      },
    });

    try {
      for (let i = 0; i < 2; i++) {
        const res = await rateLimitedApp.app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: `nobody-${runId}@example.com`, password: 'bad' },
        });
        expect(res.statusCode).toBe(401);
      }
      const blocked = await rateLimitedApp.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: `nobody-${runId}@example.com`, password: 'bad' },
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers['retry-after']).toBeDefined();
    } finally {
      await rateLimitedApp.close();
    }
  });
});
