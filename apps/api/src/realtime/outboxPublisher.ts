import { and, inArray, isNull, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { AppDatabase } from '../db/client.js';
import { outboxEvents } from '../db/schema.js';
import { getMatchLeaderboard } from '../services/leaderboardQueries.js';
import { publishMatchEvent } from './pubsub.js';

export interface OutboxWorkerHooks {
  onBallEvent?: (matchId: string, ballIdOrPayload: Record<string, unknown>) => void;
  onInningsEnded?: (payload: Record<string, unknown>) => void;
  onWicketPush?: (payload: Record<string, unknown>) => void;
  onLeaderboardUpdate?: (matchId: string, payload: Record<string, unknown>) => void;
}

const BROADCASTABLE_WS_TYPES = new Set([
  'ball',
  'chat',
  'commentary_update',
  'leaderboard_update',
  'innings_summary',
]);

export class OutboxPublisher {
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;
  private stopped = false;
  private activeSweep: Promise<number> | null = null;
  private hooks: OutboxWorkerHooks;

  constructor(
    private readonly db: AppDatabase,
    private readonly redis: Redis,
    hooks: OutboxWorkerHooks = {},
    private readonly sweepIntervalMs = 500,
  ) {
    this.hooks = hooks;
  }

  setHooks(hooks: OutboxWorkerHooks): void {
    this.hooks = { ...this.hooks, ...hooks };
  }

  private async dispatchRow(row: typeof outboxEvents.$inferSelect): Promise<void> {
    if (row.eventType === 'leaderboard_update') {
      const leaderboard = await getMatchLeaderboard(this.db, row.matchId);
      const enrichedPayload = {
        ...row.payloadJson,
        leaderboard,
      };
      await publishMatchEvent(this.redis, row.matchId, enrichedPayload);
      if (this.hooks.onLeaderboardUpdate) {
        this.hooks.onLeaderboardUpdate(row.matchId, enrichedPayload);
      }
      return;
    }

    if (BROADCASTABLE_WS_TYPES.has(row.eventType)) {
      await publishMatchEvent(this.redis, row.matchId, row.payloadJson);
    }

    if (row.eventType === 'ball' && this.hooks.onBallEvent) {
      this.hooks.onBallEvent(row.matchId, row.payloadJson);
    } else if (row.eventType === 'innings_ended' && this.hooks.onInningsEnded) {
      this.hooks.onInningsEnded(row.payloadJson);
    } else if (row.eventType === 'wicket_push' && this.hooks.onWicketPush) {
      this.hooks.onWicketPush(row.payloadJson);
    }
  }

  async publishByIds(ids: number[]): Promise<void> {
    if (ids.length === 0) return;

    const claimed = await this.db
      .update(outboxEvents)
      .set({ publishedAt: new Date() })
      .where(and(inArray(outboxEvents.id, ids), isNull(outboxEvents.publishedAt)))
      .returning();

    claimed.sort((a, b) => a.id - b.id);
    for (const row of claimed) {
      try {
        await this.dispatchRow(row);
      } catch (err) {
        // Restore unpublished state so background sweeper retries cleanly
        await this.db
          .update(outboxEvents)
          .set({ publishedAt: null })
          .where(inArray(outboxEvents.id, [row.id]));
        throw err;
      }
    }
  }

  async sweepOnce(): Promise<number> {
    if (this.sweeping || this.stopped) return 0;
    this.sweeping = true;

    const run = (async (): Promise<number> => {
      try {
        const claimedRes = await this.db.execute(sql`
          WITH claimed AS (
            SELECT id
            FROM outbox_events
            WHERE published_at IS NULL
              AND created_at < NOW() - INTERVAL '5 seconds'
            ORDER BY id ASC
            LIMIT 50
            FOR UPDATE SKIP LOCKED
          )
          UPDATE outbox_events o
          SET published_at = NOW()
          FROM claimed
          WHERE o.id = claimed.id
          RETURNING o.id::int AS id, o.match_id AS "matchId", o.event_type AS "eventType", o.seq, o.payload_json AS "payloadJson", o.published_at AS "publishedAt", o.created_at AS "createdAt"
        `);

        const rows = claimedRes.rows as Array<typeof outboxEvents.$inferSelect>;
        rows.sort((a, b) => Number(a.id) - Number(b.id));

        for (const row of rows) {
          if (this.stopped) break;
          try {
            await this.dispatchRow(row);
          } catch {
            if (this.stopped) break;
            await this.db
              .update(outboxEvents)
              .set({ publishedAt: null })
              .where(inArray(outboxEvents.id, [Number(row.id)]));
          }
        }
        return rows.length;
      } finally {
        this.sweeping = false;
        this.activeSweep = null;
      }
    })();

    this.activeSweep = run;
    return run;
  }

  start(): void {
    if (this.timer) return;
    this.stopped = false;
    const tick = () => {
      if (!this.timer || this.stopped) return;
      void this.sweepOnce().finally(() => {
        if (this.timer && !this.stopped) {
          this.timer = setTimeout(tick, this.sweepIntervalMs);
        }
      });
    };
    this.timer = setTimeout(tick, this.sweepIntervalMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.activeSweep) {
      await this.activeSweep.catch(() => 0);
    }
  }
}
