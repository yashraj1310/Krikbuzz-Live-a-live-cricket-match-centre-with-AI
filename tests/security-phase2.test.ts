import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import { buildApp, type BuiltApp } from '../apps/api/src/app.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';
import type { GoogleOAuthClient, GoogleProfileClaims } from '../apps/api/src/routes/authOauth.js';

class MockGoogleOAuthClient implements GoogleOAuthClient {
  nextProfile: GoogleProfileClaims = {
    sub: `google-sub-${Date.now()}`,
    email: `oauth.user.${Date.now()}@example.com`,
    emailVerified: true,
    name: 'Google Cricket Fan',
    avatarUrl: 'https://lh3.googleusercontent.com/a/example-avatar',
  };

  isConfigured(): boolean {
    return true;
  }

  buildAuthorizationUrl(params: { state: string; codeChallenge: string }): string {
    return `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(params.state)}&code_challenge=${encodeURIComponent(params.codeChallenge)}`;
  }

  exchangeCodeForProfile(): Promise<GoogleProfileClaims> {
    return Promise.resolve(this.nextProfile);
  }
}

function extractCookieValue(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string | null {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  for (const raw of list) {
    const firstPart = raw.split(';')[0] ?? '';
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex > 0) {
      const name = firstPart.slice(0, eqIndex).trim();
      const val = firstPart.slice(eqIndex + 1);
      if (name === cookieName) return val;
    }
  }
  return null;
}

describe('Phase 2 Security Hardening: Sessions, Reuse Detection, OAuth & Audit Logs', () => {
  let built: BuiltApp;
  let adminToken = '';
  const mockOAuth = new MockGoogleOAuthClient();
  const runId = Date.now();
  const createdEmails: string[] = [];

  beforeAll(async () => {
    await runMigrations();
    built = await buildApp({
      logger: false,
      enableSimulator: false,
      enableOutboxSweeper: false,
      enableAiWorkers: false,
      googleOAuthClient: mockOAuth,
      authRateLimitOverride: {
        maxRequests: 100,
        windowMs: 60_000,
        keyPrefix: `rl:sec-p2:${runId}`,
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
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await built.dbConn.db.delete(users).where(inArray(users.email, createdEmails));
    }
    const keys = await built.redis.keys(`rl:sec-p2*${runId}*`);
    if (keys.length > 0) {
      await built.redis.del(...keys);
    }
    await built.close();
  });

  it('supports /api/v1/* versioned API routing alongside /api/*', async () => {
    const res = await built.app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ status: string }>().status).toBe('ok');
  });

  it('rotates refresh tokens, revokes JWT on logout, and detects refresh token reuse', async () => {
    const email = `session.fan.${runId}@example.com`;
    createdEmails.push(email);

    const signupRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email, password: 'SecurePassword123!', name: 'Session Fan' },
    });
    expect(signupRes.statusCode).toBe(201);
    const token1 = signupRes.json<{ token: string }>().token;
    const rt1 = extractCookieValue(signupRes.headers['set-cookie'], 'krikbuzz_rt');
    expect(rt1).toBeTruthy();
    expect(extractCookieValue(signupRes.headers['set-cookie'], 'krikbuzz_has_session')).toBe('1');

    // Rotate refresh token via HttpOnly cookie -> succeeds and issues new refresh cookie + new access token
    const refreshRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: `krikbuzz_rt=${rt1}` },
    });
    expect(refreshRes.statusCode).toBe(200);
    const token2 = refreshRes.json<{ token: string }>().token;
    const rt2 = extractCookieValue(refreshRes.headers['set-cookie'], 'krikbuzz_rt');
    expect(token2).not.toBe(token1);
    expect(rt2).toBeTruthy();
    expect(rt2).not.toBe(rt1);

    // Old token1 JTI is revoked after rotation
    const oldMeRes = await built.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token1}` },
    });
    expect(oldMeRes.statusCode).toBe(401);

    // New token2 works
    const newMeRes = await built.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token2}` },
    });
    expect(newMeRes.statusCode).toBe(200);

    // Replaying old rt1 triggers reuse detection and revokes token2 / all sessions immediately
    const reuseRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: `krikbuzz_rt=${rt1}` },
    });
    expect(reuseRes.statusCode).toBe(401);
    expect(reuseRes.json<{ code: string }>().code).toBe('SESSION_COMPROMISED');

    const revokedAfterReuse = await built.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token2}` },
    });
    expect(revokedAfterReuse.statusCode).toBe(401);

    // Fresh login + explicit logout revokes session immediately
    const loginRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'SecurePassword123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const freshToken = loginRes.json<{ token: string }>().token;

    const logoutRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { authorization: `Bearer ${freshToken}` },
    });
    expect(logoutRes.statusCode).toBe(200);
    expect(extractCookieValue(logoutRes.headers['set-cookie'], 'krikbuzz_has_session')).toBe('');

    const afterLogoutMe = await built.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${freshToken}` },
    });
    expect(afterLogoutMe.statusCode).toBe(401);
  });

  it('prevents cross-user session IDOR and supports user data export & self-deletion', async () => {
    const emailA = `owner.a.${runId}@example.com`;
    const emailB = `attacker.b.${runId}@example.com`;
    createdEmails.push(emailA, emailB);

    const resA = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: emailA, password: 'PasswordA123!', name: 'Owner A' },
    });
    const tokenA = resA.json<{ token: string }>().token;

    const resB = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: emailB, password: 'PasswordB123!', name: 'Attacker B' },
    });
    const tokenB = resB.json<{ token: string }>().token;

    const sessListA = await built.app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(sessListA.statusCode).toBe(200);
    const sessAId = sessListA.json<{ sessions: Array<{ id: string }> }>().sessions[0]?.id;
    expect(sessAId).toBeTruthy();

    // Attacker B tries to revoke Owner A's session (IDOR -> 404)
    const idorAttempt = await built.app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${sessAId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(idorAttempt.statusCode).toBe(404);

    // Owner A exports own data cleanly and can inspect personal activity summary
    const unauthActivity = await built.app.inject({ method: 'GET', url: '/api/auth/activity' });
    expect(unauthActivity.statusCode).toBe(401);

    const activityRes = await built.app.inject({
      method: 'GET',
      url: '/api/auth/activity',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(activityRes.statusCode).toBe(200);
    expect(
      activityRes.json<{ activeSessionsCount: number }>().activeSessionsCount,
    ).toBeGreaterThanOrEqual(1);

    const exportRes = await built.app.inject({
      method: 'GET',
      url: '/api/auth/export',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.json<{ user: { email: string } }>().user.email).toBe(emailA);

    // Wrong password blocked from deleting account
    const wrongDelete = await built.app.inject({
      method: 'DELETE',
      url: '/api/auth/account',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { confirm: 'DELETE', password: 'WrongPassword!' },
    });
    expect(wrongDelete.statusCode).toBe(401);

    // Correct password deletes account and invalidates token
    const deleteRes = await built.app.inject({
      method: 'DELETE',
      url: '/api/auth/account',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { confirm: 'DELETE', password: 'PasswordA123!' },
    });
    expect(deleteRes.statusCode).toBe(200);

    const postDeleteMe = await built.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(postDeleteMe.statusCode).toBe(401);
  });

  it('enforces Google OAuth CSRF state checks, email_verified guard, and creates fan session safely', async () => {
    const oauthEmail = `google.fan.${runId}@example.com`;
    createdEmails.push(oauthEmail);
    mockOAuth.nextProfile = {
      sub: `google-sub-${runId}`,
      email: oauthEmail,
      emailVerified: true,
      name: 'Verified Google Fan',
      avatarUrl: 'https://lh3.googleusercontent.com/a/test',
    };

    const startRes = await built.app.inject({ method: 'GET', url: '/api/auth/google' });
    expect(startRes.statusCode).toBe(302);
    const location = startRes.headers.location ?? '';
    const stateParam = new URL(location).searchParams.get('state') ?? '';
    const oauthCookie = extractCookieValue(startRes.headers['set-cookie'], 'krikbuzz_oauth');
    expect(stateParam.length).toBeGreaterThan(10);
    expect(oauthCookie).toBeTruthy();

    // Tampered state rejected
    const badState = await built.app.inject({
      method: 'GET',
      url: `/api/auth/google/callback?code=fake&state=wrong-state`,
      headers: { cookie: `krikbuzz_oauth=${oauthCookie}` },
    });
    expect(badState.statusCode).toBe(401);

    // Valid callback sets HttpOnly refresh cookie without placing access token in URL
    const goodCb = await built.app.inject({
      method: 'GET',
      url: `/api/auth/google/callback?code=valid-code&state=${encodeURIComponent(stateParam)}`,
      headers: { cookie: `krikbuzz_oauth=${oauthCookie}` },
    });
    expect(goodCb.statusCode).toBe(302);
    expect(goodCb.headers.location).not.toContain('token=');
    const rtCookie = extractCookieValue(goodCb.headers['set-cookie'], 'krikbuzz_rt');
    expect(rtCookie).toBeTruthy();

    // Refresh cookie exchanges for real fan JWT
    const exchangeRes = await built.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: `krikbuzz_rt=${rtCookie}` },
    });
    expect(exchangeRes.statusCode).toBe(200);
    expect(exchangeRes.json<{ user: { role: string; email: string } }>().user).toMatchObject({
      email: oauthEmail,
      role: 'fan',
    });

    // Admin audit logs capture events cleanly without exposing passwords/secrets
    const auditRes = await built.app.inject({
      method: 'GET',
      url: '/api/admin/audit-logs',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(auditRes.statusCode).toBe(200);
    const logsText = auditRes.body;
    expect(logsText).toContain('token_reuse_detected');
    expect(logsText).toContain('oauth_login');
    expect(logsText).not.toContain(built.env.ADMIN_PASSWORD);
  });
});
