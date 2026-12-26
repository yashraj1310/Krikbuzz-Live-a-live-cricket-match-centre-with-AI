import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  calculateRunRate,
  formatOversDisplay,
  type ExtraType,
  type InningsSummaryDto,
  type MatchFormat,
  type WicketType,
} from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import {
  ballCommentary,
  balls,
  innings,
  inningsSummaries,
  matches,
  playerInningsStats,
  players,
  teams,
} from '../db/schema.js';
import type { OutboxPublisher } from '../realtime/outboxPublisher.js';
import { publishMatchEvent } from '../realtime/pubsub.js';
import type { Redis } from 'ioredis';
import type { AIQuotaManager } from './quotaManager.js';
import {
  AIProviderError,
  type AIProvider,
  type BallFactContext,
  type VerifiedInningsSnapshot,
} from './types.js';

export class BallCommentaryWorker {
  private readonly pendingKeys = new Set<string>();
  private queue: Array<{ matchId: string; seq: number }> = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private processing = false;
  private stopped = false;
  private activeFlush: Promise<void> | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly redis: Redis,
    private aiProvider: AIProvider,
    private readonly quotaManager: AIQuotaManager,
    private readonly batchSize = 3,
    private readonly batchWindowMs = 250,
    private readonly shouldProcessMatch: (matchId: string) => boolean = () => true,
  ) {}

  setAIProvider(provider: AIProvider): void {
    this.aiProvider = provider;
  }

  enqueue(matchId: string, seq: number): void {
    if (this.stopped) return;
    const key = `${matchId}:${seq}`;
    if (this.pendingKeys.has(key)) return;
    this.pendingKeys.add(key);
    this.queue.push({ matchId, seq });

    if (this.queue.length >= this.batchSize) {
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      void this.flush();
      return;
    }

    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flush();
      }, this.batchWindowMs);
    }
  }

  async flush(): Promise<void> {
    while (!this.stopped) {
      if (this.activeFlush) {
        await this.activeFlush.catch(() => undefined);
      }
      if (this.queue.length === 0 || this.stopped) {
        return;
      }
      if (this.processing) {
        continue;
      }

      this.processing = true;
      const task = (async () => {
        try {
          while (this.queue.length > 0 && !this.stopped) {
            const batch = this.queue.splice(0, this.batchSize);
            for (const item of batch) {
              this.pendingKeys.delete(`${item.matchId}:${item.seq}`);
            }
            await this.processBatch(batch);
          }
        } finally {
          this.processing = false;
          this.activeFlush = null;
        }
      })();

      this.activeFlush = task;
      await task;
      if (this.queue.length === 0) {
        return;
      }
    }
  }

  private async processBatch(items: Array<{ matchId: string; seq: number }>): Promise<void> {
    const byMatch = new Map<string, number[]>();
    for (const item of items) {
      const list = byMatch.get(item.matchId) ?? [];
      list.push(item.seq);
      byMatch.set(item.matchId, list);
    }

    for (const [matchId, seqs] of byMatch) {
      if (this.stopped) return;
      if (!this.shouldProcessMatch(matchId)) {
        continue;
      }
      const pendingRows = await this.db
        .select({
          commentaryId: ballCommentary.id,
          ballId: ballCommentary.ballId,
          seq: balls.seq,
          innings: balls.inningsNumber,
          over: balls.overNumber,
          ballInOver: balls.ballInOver,
          overs: balls.oversDisplay,
          runsTotal: balls.runsTotal,
          runsBatter: balls.runsBatter,
          runsExtras: balls.runsExtras,
          extraType: balls.extraType,
          isWicket: balls.isWicket,
          wicketType: balls.wicketType,
          scoreAfter: balls.scoreAfter,
          wicketsAfter: balls.wicketsAfter,
          runRateAfter: balls.runRateAfter,
          batterId: balls.batterId,
          bowlerId: balls.bowlerId,
        })
        .from(ballCommentary)
        .innerJoin(balls, eq(balls.id, ballCommentary.ballId))
        .where(
          and(
            eq(ballCommentary.matchId, matchId),
            inArray(ballCommentary.seq, seqs),
            eq(ballCommentary.status, 'pending'),
          ),
        )
        .orderBy(asc(balls.seq));

      if (pendingRows.length === 0) continue;

      const playerIds = Array.from(new Set(pendingRows.flatMap((r) => [r.batterId, r.bowlerId])));
      const pRows = await this.db
        .select({ id: players.id, name: players.name })
        .from(players)
        .where(inArray(players.id, playerIds));
      const pMap = new Map(pRows.map((p) => [p.id, p.name]));

      const contexts: BallFactContext[] = pendingRows.map((r) => ({
        seq: r.seq,
        innings: r.innings as 1 | 2,
        over: r.over,
        ballInOver: r.ballInOver,
        overs: r.overs,
        batterName: pMap.get(r.batterId) ?? 'Batter',
        bowlerName: pMap.get(r.bowlerId) ?? 'Bowler',
        runsTotal: r.runsTotal,
        runsBatter: r.runsBatter,
        runsExtras: r.runsExtras,
        extraType: r.extraType as ExtraType,
        isWicket: r.isWicket,
        wicketType: (r.wicketType as WicketType | null) ?? null,
        scoreAfter: r.scoreAfter,
        wicketsAfter: r.wicketsAfter,
        runRateAfter: Number(r.runRateAfter),
      }));

      const quota = await this.quotaManager.tryConsume('commentary');
      if (!quota.allowed) {
        await this.markBatchStatus(
          matchId,
          pendingRows.map((r) => r.ballId),
          seqs,
          'unavailable_quota',
          'Daily commentary quota limit reached',
        );
        continue;
      }

      try {
        const lines = await this.callWithRetry(contexts);
        const lineBySeq = new Map(lines.map((l) => [l.seq, l.line]));

        for (const row of pendingRows) {
          const line = lineBySeq.get(row.seq);
          if (!line) {
            await this.markBallFailed(
              matchId,
              row.ballId,
              row.seq,
              'Missing commentary item for seq',
            );
            continue;
          }

          await this.db
            .update(ballCommentary)
            .set({
              status: 'generated',
              text: line,
              provider: this.aiProvider.name,
              model: this.aiProvider.model,
              attempts: 1,
              updatedAt: new Date(),
            })
            .where(
              and(eq(ballCommentary.ballId, row.ballId), eq(ballCommentary.status, 'pending')),
            );

          await publishMatchEvent(this.redis, matchId, {
            type: 'commentary_update',
            matchId,
            seq: row.seq,
            commentary: line,
            commentaryStatus: 'generated',
            provider: this.aiProvider.name,
            model: this.aiProvider.model,
          });
        }
      } catch (err) {
        if (this.stopped) return;
        const status =
          err instanceof AIProviderError && err.kind === 'quota_exhausted'
            ? 'unavailable_quota'
            : 'failed';
        const reason = err instanceof Error ? err.message.slice(0, 180) : 'AI commentary failed';
        await this.markBatchStatus(
          matchId,
          pendingRows.map((r) => r.ballId),
          pendingRows.map((r) => r.seq),
          status,
          reason,
        );
      }
    }
  }

  private async callWithRetry(contexts: readonly BallFactContext[]) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.aiProvider.generateCommentaryBatch(contexts);
      } catch (err) {
        lastError = err;
        if (
          err instanceof AIProviderError &&
          (err.kind === 'quota_exhausted' || err.kind === 'rate_limit')
        ) {
          throw err;
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
    }
    throw lastError;
  }

  private async markBallFailed(
    matchId: string,
    ballId: string,
    seq: number,
    reason: string,
  ): Promise<void> {
    await this.db
      .update(ballCommentary)
      .set({
        status: 'failed',
        text: null,
        errorReason: reason,
        attempts: 1,
        updatedAt: new Date(),
      })
      .where(and(eq(ballCommentary.ballId, ballId), eq(ballCommentary.status, 'pending')));

    await publishMatchEvent(this.redis, matchId, {
      type: 'commentary_update',
      matchId,
      seq,
      commentary: null,
      commentaryStatus: 'failed',
    });
  }

  private async markBatchStatus(
    matchId: string,
    ballIds: string[],
    seqs: number[],
    status: 'unavailable_quota' | 'failed',
    reason: string,
  ): Promise<void> {
    await this.db
      .update(ballCommentary)
      .set({
        status,
        text: null,
        errorReason: reason,
        attempts: 1,
        updatedAt: new Date(),
      })
      .where(and(inArray(ballCommentary.ballId, ballIds), eq(ballCommentary.status, 'pending')));

    for (const seq of seqs) {
      await publishMatchEvent(this.redis, matchId, {
        type: 'commentary_update',
        matchId,
        seq,
        commentary: null,
        commentaryStatus: status,
      });
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.queue = [];
    this.pendingKeys.clear();
    if (this.activeFlush) {
      await this.activeFlush.catch(() => undefined);
    }
  }
}

export class InningsSummaryWorker {
  private readonly inFlight = new Set<Promise<unknown>>();
  private stopped = false;

  constructor(
    private readonly db: AppDatabase,
    private readonly redis: Redis,
    private aiProvider: AIProvider,
    private readonly quotaManager: AIQuotaManager,
    private readonly shouldProcessMatch: (matchId: string) => boolean = () => true,
  ) {}

  setAIProvider(provider: AIProvider): void {
    this.aiProvider = provider;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.inFlight.size > 0) {
      await Promise.allSettled(Array.from(this.inFlight));
    }
  }

  async generateForInnings(
    matchId: string,
    cycleNumber: number,
    inningsNumber: 1 | 2,
  ): Promise<InningsSummaryDto | null> {
    if (this.stopped) return null;
    const job = this.runGenerateForInnings(matchId, cycleNumber, inningsNumber);
    this.inFlight.add(job);
    try {
      return await job;
    } finally {
      this.inFlight.delete(job);
    }
  }

  private async runGenerateForInnings(
    matchId: string,
    cycleNumber: number,
    inningsNumber: 1 | 2,
  ): Promise<InningsSummaryDto | null> {
    if (!this.shouldProcessMatch(matchId)) {
      return null;
    }

    const [summaryRow] = await this.db
      .select()
      .from(inningsSummaries)
      .where(
        and(
          eq(inningsSummaries.matchId, matchId),
          eq(inningsSummaries.cycleNumber, cycleNumber),
          eq(inningsSummaries.inningsNumber, inningsNumber),
        ),
      )
      .limit(1);

    if (!summaryRow || summaryRow.status !== 'pending') {
      return null;
    }

    const [matchRow] = await this.db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
    const [innRow] = await this.db
      .select()
      .from(innings)
      .where(
        and(
          eq(innings.matchId, matchId),
          eq(innings.cycleNumber, cycleNumber),
          eq(innings.inningsNumber, inningsNumber),
        ),
      )
      .limit(1);
    if (!matchRow || !innRow) return null;

    const teamRows = await this.db.select().from(teams);
    const teamShortMap = new Map(teamRows.map((t) => [t.id, t.shortName]));

    const statsRows = await this.db
      .select({
        name: players.name,
        teamId: players.teamId,
        runsScored: playerInningsStats.runsScored,
        ballsFaced: playerInningsStats.ballsFaced,
        fours: playerInningsStats.fours,
        sixes: playerInningsStats.sixes,
        isOut: playerInningsStats.isOut,
        oversBowledBalls: playerInningsStats.oversBowledBalls,
        runsConceded: playerInningsStats.runsConceded,
        wicketsTaken: playerInningsStats.wicketsTaken,
      })
      .from(playerInningsStats)
      .innerJoin(players, eq(players.id, playerInningsStats.playerId))
      .where(eq(playerInningsStats.inningsId, innRow.id));

    const snapshot: VerifiedInningsSnapshot = {
      matchId,
      title: matchRow.title,
      format: matchRow.format as MatchFormat,
      cycleNumber,
      inningsNumber,
      battingTeamShortName:
        teamShortMap.get(innRow.battingTeamId) ?? innRow.battingTeamId.toUpperCase(),
      bowlingTeamShortName:
        teamShortMap.get(innRow.bowlingTeamId) ?? innRow.bowlingTeamId.toUpperCase(),
      totalRuns: innRow.totalRuns,
      wickets: innRow.wickets,
      overs: formatOversDisplay(innRow.legalBalls),
      runRate: calculateRunRate(innRow.totalRuns, innRow.legalBalls),
      extras: innRow.extras,
      topBatters: statsRows
        .filter((s) => s.ballsFaced > 0 || s.runsScored > 0)
        .sort((a, b) => b.runsScored - a.runsScored)
        .slice(0, 3)
        .map((s) => ({
          inningsNumber,
          name: s.name,
          teamShortName: teamShortMap.get(s.teamId) ?? s.teamId.toUpperCase(),
          runs: s.runsScored,
          balls: s.ballsFaced,
          fours: s.fours,
          sixes: s.sixes,
          strikeRate:
            s.ballsFaced > 0 ? Number(((s.runsScored * 100) / s.ballsFaced).toFixed(1)) : 0,
          isOut: s.isOut,
        })),
      topBowlers: statsRows
        .filter((s) => s.oversBowledBalls > 0)
        .sort((a, b) => b.wicketsTaken - a.wicketsTaken || a.runsConceded - b.runsConceded)
        .slice(0, 3)
        .map((s) => ({
          inningsNumber,
          name: s.name,
          teamShortName: teamShortMap.get(s.teamId) ?? s.teamId.toUpperCase(),
          overs: formatOversDisplay(s.oversBowledBalls),
          runsConceded: s.runsConceded,
          wickets: s.wicketsTaken,
          economy:
            s.oversBowledBalls > 0
              ? Number(((s.runsConceded * 6) / s.oversBowledBalls).toFixed(2))
              : 0,
        })),
    };

    const quota = await this.quotaManager.tryConsume('summary');
    if (!quota.allowed) {
      const [updated] = await this.db
        .update(inningsSummaries)
        .set({ status: 'unavailable_quota', updatedAt: new Date() })
        .where(eq(inningsSummaries.id, summaryRow.id))
        .returning();
      return this.toDto(updated ?? summaryRow);
    }

    try {
      const result = await this.aiProvider.generateInningsSummary(snapshot);
      const [updated] = await this.db
        .update(inningsSummaries)
        .set({
          status: 'generated',
          highlightsJson: result.highlights,
          provider: this.aiProvider.name,
          model: this.aiProvider.model,
          updatedAt: new Date(),
        })
        .where(eq(inningsSummaries.id, summaryRow.id))
        .returning();

      const dto = this.toDto(updated ?? summaryRow);
      await publishMatchEvent(this.redis, matchId, {
        type: 'innings_summary',
        ...dto,
      });
      return dto;
    } catch (err) {
      const status =
        err instanceof AIProviderError && err.kind === 'quota_exhausted'
          ? 'unavailable_quota'
          : 'failed';
      const [updated] = await this.db
        .update(inningsSummaries)
        .set({ status, updatedAt: new Date() })
        .where(eq(inningsSummaries.id, summaryRow.id))
        .returning();
      return this.toDto(updated ?? summaryRow);
    }
  }

  private toDto(row: typeof inningsSummaries.$inferSelect): InningsSummaryDto {
    return {
      id: row.id,
      matchId: row.matchId,
      cycleNumber: row.cycleNumber,
      inningsNumber: row.inningsNumber as 1 | 2,
      status: row.status as InningsSummaryDto['status'],
      highlights: row.highlightsJson ?? null,
      provider: row.provider ?? null,
      model: row.model ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

export function attachOutboxAIHooks(params: {
  outboxPublisher: OutboxPublisher;
  commentaryWorker: BallCommentaryWorker;
  summaryWorker: InningsSummaryWorker;
}): void {
  params.outboxPublisher.setHooks({
    onBallEvent: (matchId, payload) => {
      if (typeof payload.seq === 'number') {
        params.commentaryWorker.enqueue(matchId, payload.seq);
      }
    },
    onInningsEnded: (payload) => {
      const matchId = typeof payload.matchId === 'string' ? payload.matchId : '';
      const cycleNumber = typeof payload.cycleNumber === 'number' ? payload.cycleNumber : 1;
      const inningsNumber = payload.inningsNumber === 2 ? 2 : 1;
      if (matchId) {
        void params.summaryWorker.generateForInnings(matchId, cycleNumber, inningsNumber);
      }
    },
  });
}
