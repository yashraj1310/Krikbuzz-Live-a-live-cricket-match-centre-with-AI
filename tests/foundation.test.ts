import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { FORMAT_DEFAULT_OVERS, MATCH_FORMATS, PREDICTION_BUCKETS } from '@krikbuzz/shared';
import { loadEnv } from '../apps/api/src/config/env.js';

describe('Phase 1 Foundation & Infrastructure Verification', () => {
  it('validates local .env safely with configured AI provider bounds', () => {
    const env = loadEnv();
    expect(['mock', 'gemini', 'groq']).toContain(env.AI_PROVIDER);
    expect(env.DEMO_OVERS_PER_INNINGS).toBe(5);
    expect(env.DEMO_BALL_INTERVAL_MS).toBeLessThanOrEqual(3000);
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(32);

    const renderNormalized = loadEnv({
      DATABASE_URL: env.DATABASE_URL,
      REDIS_URL: env.REDIS_URL,
      JWT_SECRET: env.JWT_SECRET,
      ADMIN_EMAIL: env.ADMIN_EMAIL,
      ADMIN_PASSWORD: env.ADMIN_PASSWORD,
      RENDER_EXTERNAL_URL: 'https://krikbuzz-live-web.onrender.com/',
    });
    expect(renderNormalized.CORS_ORIGIN).toBe('https://krikbuzz-live-web.onrender.com');
    expect(renderNormalized.GOOGLE_REDIRECT_URI).toBe(
      'https://krikbuzz-live-web.onrender.com/api/auth/google/callback',
    );
  });

  it('exposes multi-format cricket constants and prediction buckets', () => {
    expect(MATCH_FORMATS).toEqual(['T5', 'T10', 'T20', 'ODI', 'CUSTOM']);
    expect(FORMAT_DEFAULT_OVERS.T5).toBe(5);
    expect(FORMAT_DEFAULT_OVERS.T20).toBe(20);
    expect(FORMAT_DEFAULT_OVERS.ODI).toBe(50);
    expect(PREDICTION_BUCKETS).toEqual(['0-5', '6-10', '11+']);
  });

  it('connects to local Docker PostgreSQL with authenticated credentials', async () => {
    const env = loadEnv();
    const pool = new Pool({ connectionString: env.DATABASE_URL });
    try {
      const result = await pool.query<{ ok: number; db: string }>(
        'SELECT 1 AS ok, current_database() AS db',
      );
      expect(result.rows[0]?.ok).toBe(1);
      expect(result.rows[0]?.db).toBe('krikbuzz');
    } finally {
      await pool.end();
    }
  });

  it('connects to local Docker Redis with password auth and rejects unauthenticated access', async () => {
    const env = loadEnv();

    const unauth = new Redis('redis://127.0.0.1:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    unauth.on('error', () => {});
    await expect(unauth.ping()).rejects.toThrow(/NOAUTH/i);
    unauth.disconnect();

    const authClient = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
    try {
      const pong = await authClient.ping();
      expect(pong).toBe('PONG');
    } finally {
      await authClient.quit();
    }
  });
});
