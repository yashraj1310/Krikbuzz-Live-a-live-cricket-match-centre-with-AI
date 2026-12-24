import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import { loadEnv } from '../apps/api/src/config/env.js';
import { createDbConnection, type DbConnection } from '../apps/api/src/db/client.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { innings, matches, players, predictions, teams, users } from '../apps/api/src/db/schema.js';
import { seedDatabase } from '../apps/api/src/db/seed.js';

describe('Phase 2 Database Schema, Migrations & Seed Verification', () => {
  let conn: DbConnection;

  beforeAll(async () => {
    await runMigrations();
    conn = createDbConnection();
    await seedDatabase(conn.db);
  });

  afterAll(async () => {
    await conn.close();
  });

  it('creates all 17 relational tables and partial outbox index', async () => {
    const tablesRes = await conn.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    );
    const tableNames = tablesRes.rows.map((r) => r.table_name);
    expect(tableNames).toEqual(
      expect.arrayContaining([
        'admin_actions',
        'ball_commentary',
        'balls',
        'chat_messages',
        'innings',
        'innings_summaries',
        'leaderboard_entries',
        'matches',
        'moderation_records',
        'outbox_events',
        'player_innings_stats',
        'players',
        'prediction_results',
        'predictions',
        'push_subscriptions',
        'teams',
        'users',
      ]),
    );

    const idxRes = await conn.pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'outbox_events' AND indexname = 'idx_outbox_unpublished'`,
    );
    expect(idxRes.rows[0]?.indexdef).toContain('WHERE (published_at IS NULL)');
  });

  it('seeds teams, players, admin user (Argon2id), and demo match idempotently', async () => {
    await seedDatabase(conn.db);

    const teamRows = await conn.db.select().from(teams);
    const playerRows = await conn.db.select().from(players);
    const [demoMatch] = await conn.db.select().from(matches).where(eq(matches.id, 'demo'));
    const demoInnings = await conn.db.select().from(innings).where(eq(innings.matchId, 'demo'));

    expect(teamRows).toHaveLength(4);
    expect(playerRows).toHaveLength(44);
    expect(demoMatch).toBeDefined();
    expect(demoMatch?.format).toBe('T5');
    expect(demoMatch?.oversPerInnings).toBe(5);
    expect(demoMatch?.isContinuousDemo).toBe(true);
    expect(demoMatch?.lastSeq).toBeGreaterThanOrEqual(0);
    expect(demoInnings.length).toBeGreaterThanOrEqual(1);

    const env = loadEnv();
    const [admin] = await conn.db
      .select()
      .from(users)
      .where(eq(users.email, env.ADMIN_EMAIL.trim().toLowerCase()));
    expect(admin?.role).toBe('admin');
    expect(admin?.passwordHash).toBeTruthy();
    if (!admin?.passwordHash) {
      throw new Error('Expected seeded admin user to have an Argon2id password hash');
    }
    expect(admin.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await argon2.verify(admin.passwordHash, env.ADMIN_PASSWORD)).toBe(true);
  });

  it('enforces CHECK and UNIQUE constraints at PostgreSQL level', async () => {
    const testEmail = `phase2-test-${Date.now()}@krikbuzz.local`;
    let createdUserId: string | undefined;

    try {
      await expect(
        conn.db.insert(users).values({
          email: `bad-role-${Date.now()}@krikbuzz.local`,
          passwordHash: '$argon2id$fake',
          name: 'Bad Role',
          role: 'superadmin',
        }),
      ).rejects.toThrow();

      const [u] = await conn.db
        .insert(users)
        .values({
          email: testEmail,
          passwordHash: '$argon2id$fake',
          name: 'Test Fan',
          role: 'fan',
        })
        .returning();
      createdUserId = u!.id;

      await expect(
        conn.db.insert(users).values({
          email: testEmail,
          passwordHash: '$argon2id$fake',
          name: 'Duplicate Email',
          role: 'fan',
        }),
      ).rejects.toThrow();

      await expect(
        conn.db.insert(matches).values({
          id: `bad-overs-${Date.now()}`,
          title: 'Invalid Overs',
          format: 'CUSTOM',
          oversPerInnings: 51,
          teamAId: 'ind',
          teamBId: 'aus',
        }),
      ).rejects.toThrow();

      await conn.db.insert(predictions).values({
        userId: createdUserId,
        matchId: 'demo',
        cycleNumber: 99999,
        inningsNumber: 1,
        overNumber: 1,
        bucket: '6-10',
      });

      await expect(
        conn.db.insert(predictions).values({
          userId: createdUserId,
          matchId: 'demo',
          cycleNumber: 99999,
          inningsNumber: 1,
          overNumber: 1,
          bucket: '11+',
        }),
      ).rejects.toThrow();

      await expect(
        conn.pool.query(
          `INSERT INTO prediction_results (prediction_id, user_id, match_id, cycle_number, innings_number, over_number, actual_runs, actual_bucket, points_awarded, outcome)
           SELECT id, user_id, match_id, cycle_number, innings_number, over_number, 7, '6-10', 7, 'exact'
           FROM predictions WHERE user_id = $1`,
          [createdUserId],
        ),
      ).rejects.toThrow();
    } finally {
      if (createdUserId) {
        await conn.db.execute(sql`DELETE FROM users WHERE id = ${createdUserId}`);
      }
    }
  });
});
