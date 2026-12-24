import type { Redis } from 'ioredis';
import type { AppEnv } from '../config/env.js';

export type AIQuotaPool = 'commentary' | 'summary' | 'interactive';

const CONSUME_QUOTA_LUA = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local ttlSeconds = tonumber(ARGV[2])

local current = tonumber(redis.call('GET', key) or '0')
if current >= limit then
  return { 0, current }
end

local nextVal = redis.call('INCR', key)
if nextVal == 1 then
  redis.call('EXPIRE', key, ttlSeconds)
end
return { 1, nextVal }
`;

export interface AIQuotaStatus {
  dateUtc: string;
  commentary: { used: number; limit: number };
  summary: { used: number; limit: number };
  interactive: { used: number; limit: number };
}

export class AIQuotaManager {
  private readonly summaryLimit = 100;

  constructor(
    private readonly redis: Redis,
    private readonly env: AppEnv,
    private readonly keyPrefix = 'ai:quota',
  ) {}

  private getDateKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private getLimit(pool: AIQuotaPool): number {
    switch (pool) {
      case 'commentary':
        return this.env.AI_DAILY_COMMENTARY_CALL_LIMIT;
      case 'interactive':
        return this.env.AI_DAILY_INTERACTIVE_RESERVE;
      case 'summary':
        return this.summaryLimit;
    }
  }

  private buildRedisKey(pool: AIQuotaPool, dateStr: string): string {
    return `${this.keyPrefix}:${dateStr}:${pool}`;
  }

  async tryConsume(pool: AIQuotaPool): Promise<{ allowed: boolean; used: number; limit: number }> {
    const limit = this.getLimit(pool);
    if (limit <= 0) {
      return { allowed: false, used: 0, limit: 0 };
    }

    const key = this.buildRedisKey(pool, this.getDateKey());
    const res = (await this.redis.eval(
      CONSUME_QUOTA_LUA,
      1,
      key,
      String(limit),
      '172800', // 48 hours TTL
    )) as [number, number];

    return {
      allowed: res[0] === 1,
      used: res[1],
      limit,
    };
  }

  async getStatus(): Promise<AIQuotaStatus> {
    const dateUtc = this.getDateKey();
    const [cRaw, sRaw, iRaw] = await Promise.all([
      this.redis.get(this.buildRedisKey('commentary', dateUtc)),
      this.redis.get(this.buildRedisKey('summary', dateUtc)),
      this.redis.get(this.buildRedisKey('interactive', dateUtc)),
    ]);

    return {
      dateUtc,
      commentary: {
        used: Number(cRaw ?? 0),
        limit: this.getLimit('commentary'),
      },
      summary: {
        used: Number(sRaw ?? 0),
        limit: this.getLimit('summary'),
      },
      interactive: {
        used: Number(iRaw ?? 0),
        limit: this.getLimit('interactive'),
      },
    };
  }
}
