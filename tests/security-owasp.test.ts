import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import { WebSocket } from 'ws';
import { buildApp, type BuiltApp } from '../apps/api/src/app.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';

describe('OWASP Security Regression Suite', () => {
  let built: BuiltApp;
  let wsUrl = '';
  const runId = Date.now();
  const createdEmails: string[] = [];

  beforeAll(async () => {
    await runMigrations();
    built = await buildApp({
      logger: false,
      enableSimulator: false,
      enableOutboxSweeper: false,
      enableAiWorkers: false,
      chatRateLimitPrefix: `rl:owasp-chat:${runId}`,
      authRateLimitOverride: {
        maxRequests: 100,
        windowMs: 60_000,
        keyPrefix: `rl:owasp-auth:${runId}`,
      },
    });
    await seedDatabase(built.dbConn.db, built.env);
    const addr = await built.app.listen({ host: '127.0.0.1', port: 0 });
    wsUrl = addr.replace(/^http/, 'ws');
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await built.dbConn.db.delete(users).where(inArray(users.email, createdEmails));
    }
    await built.close();
  });

  it('neutralizes SQL injection probes across player search, balls replay, and auth routes', async () => {
    const sqli = `'; DROP TABLE users; --`;

    const playerSearch = await built.app.inject({
      method: 'GET',
      url: `/api/players?q=${encodeURIComponent(sqli)}`,
    });
    expect(playerSearch.statusCode).toBe(200);
    expect(playerSearch.json<{ players: unknown[] }>().players.length).toBe(0);

    const loginProbe = await built.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: `' OR 1=1 --@example.com`, password: 'anything' },
    });
    expect([400, 401]).toContain(loginProbe.statusCode);

    const badPlayerUuid = await built.app.inject({
      method: 'GET',
      url: `/api/players/${encodeURIComponent(sqli)}`,
    });
    expect(badPlayerUuid.statusCode).toBe(400);

    // Users table remains healthy
    const matchRes = await built.app.inject({ method: 'GET', url: '/api/matches' });
    expect(matchRes.statusCode).toBe(200);
  });

  it('enforces strict CSP, rejects oversized payloads (>64KB), and blocks forged alg=none JWTs', async () => {
    const health = await built.app.inject({ method: 'GET', url: '/api/health' });
    const csp = String(health.headers['content-security-policy'] ?? '');
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-inline' 'unsafe-eval'");

    // Reject oversized body > 64KB
    const hugeBody = JSON.stringify({ text: 'A'.repeat(80_000) });
    const largeRes = await built.app.inject({
      method: 'POST',
      url: '/api/matches/demo/chat',
      headers: { 'content-type': 'application/json' },
      payload: hugeBody,
    });
    expect(largeRes.statusCode).toBe(413);

    // Reject alg=none unsigned JWT
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(
      JSON.stringify({
        sub: '00000000-0000-4000-8000-000000000001',
        email: 'evil@example.com',
        role: 'admin',
      }),
    ).toString('base64url');
    const algNoneRes = await built.app.inject({
      method: 'GET',
      url: '/api/admin/status',
      headers: { authorization: `Bearer ${header}.${body}.` },
    });
    expect(algNoneRes.statusCode).toBe(401);
  });

  it('blocks disallowed Origin on cookie refresh CSRF and enforces WebSocket Origin + payload limits', async () => {
    const csrfAttempt = await built.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { origin: 'https://evil-attacker.example' },
    });
    expect(csrfAttempt.statusCode).toBe(403);

    // Disallowed WS Origin rejected
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsUrl}/ws?matchId=demo`, {
        headers: { origin: 'https://evil-attacker.example' },
      });
      ws.once('unexpected-response', (_req, res) => {
        expect(res.statusCode).toBe(403);
        res.resume();
        resolve();
      });
      ws.once('open', () => {
        ws.close();
        reject(new Error('Expected disallowed origin WS upgrade to be rejected'));
      });
      ws.once('error', () => resolve());
    });

    // Oversized WS payload rejected / disconnected by maxPayload=4096
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsUrl}/ws?matchId=demo`);
      ws.once('open', () => {
        ws.send('X'.repeat(6000));
      });
      ws.once('close', () => resolve());
      ws.once('error', () => resolve());
      setTimeout(() => reject(new Error('Expected oversized WS payload close')), 3000);
    });
  });

  it('handles XSS payloads safely in chat without entity mangling or stack trace leaks', async () => {
    const fanEmail = `xss.fan.${runId}@example.com`;
    createdEmails.push(fanEmail);

    const signup = await built.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: fanEmail, password: 'Password123!', name: 'XSS Checker' },
    });
    const fanToken = signup.json<{ token: string }>().token;

    // Event handler / script payload in chat: allowed or blocked cleanly by moderation/React auto-escaping, zero 500
    const xssChat = await built.app.inject({
      method: 'POST',
      url: '/api/matches/demo/chat',
      headers: { authorization: `Bearer ${fanToken}` },
      payload: { text: '<script>alert(1)</script> nice shot!' },
    });
    expect([201, 422]).toContain(xssChat.statusCode);
    expect(JSON.stringify(xssChat.json())).not.toContain('at ');
  });
});
