import crypto from 'node:crypto';
import type { Redis } from 'ioredis';
import type { AppDatabase } from '../db/client.js';
import { bowlDelivery, type CommittedBallResult } from '../engine/matchEngine.js';

const ACQUIRE_OR_RENEW_LOCK_LUA = `
local key = KEYS[1]
local instanceId = ARGV[1]
local leaseMs = tonumber(ARGV[2])

local current = redis.call('GET', key)
if not current then
  redis.call('SET', key, instanceId, 'PX', leaseMs)
  return 1
end

if current == instanceId then
  redis.call('PEXPIRE', key, leaseMs)
  return 1
end

return 0
`;

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export interface DemoSimulatorOptions {
  db: AppDatabase;
  redis: Redis;
  intervalMs: number;
  lockKey?: string;
  leaseMs?: number;
  instanceId?: string;
  onBallCommitted?: (result: CommittedBallResult) => Promise<void> | void;
  onError?: (error: unknown) => void;
}

export class DemoSimulator {
  readonly instanceId: string;
  private readonly db: AppDatabase;
  private readonly redis: Redis;
  private readonly intervalMs: number;
  private readonly lockKey: string;
  private readonly leaseMs: number;
  private readonly onBallCommitted?: (result: CommittedBallResult) => Promise<void> | void;
  private readonly onError?: (error: unknown) => void;

  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticking = false;
  private isLeader = false;

  constructor(options: DemoSimulatorOptions) {
    this.db = options.db;
    this.redis = options.redis;
    this.intervalMs = options.intervalMs;
    this.lockKey = options.lockKey ?? 'lock:simulator:demo';
    this.leaseMs = options.leaseMs ?? Math.max(8000, options.intervalMs * 3);
    this.instanceId = options.instanceId ?? crypto.randomUUID();
    this.onBallCommitted = options.onBallCommitted;
    this.onError = options.onError;
  }

  getIsLeader(): boolean {
    return this.isLeader;
  }

  getIsRunning(): boolean {
    return this.running;
  }

  async tryAcquireOrRenewLeadership(): Promise<boolean> {
    const acquired = (await this.redis.eval(
      ACQUIRE_OR_RENEW_LOCK_LUA,
      1,
      this.lockKey,
      this.instanceId,
      String(this.leaseMs),
    )) as number;
    this.isLeader = acquired === 1;
    return this.isLeader;
  }

  async runSingleTick(): Promise<CommittedBallResult | null> {
    if (this.ticking) return null;
    this.ticking = true;
    try {
      const leader = await this.tryAcquireOrRenewLeadership();
      if (!leader) return null;

      const committed = await bowlDelivery(this.db, 'demo', undefined, 'simulator');
      if (this.onBallCommitted) {
        await this.onBallCommitted(committed);
      }
      return committed;
    } catch (err) {
      if (this.onError) {
        this.onError(err);
      }
      return null;
    } finally {
      this.ticking = false;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    const scheduleNext = (): void => {
      if (!this.running) return;
      this.timer = setTimeout(() => {
        void this.runSingleTick().finally(() => {
          scheduleNext();
        });
      }, this.intervalMs);
    };

    // Kick off first tick promptly so freshly booted services emit within <= 3s
    void this.runSingleTick().finally(() => {
      scheduleNext();
    });
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      await this.redis.eval(RELEASE_LOCK_LUA, 1, this.lockKey, this.instanceId);
    } catch {
      // Ignore release errors during shutdown
    }
    this.isLeader = false;
  }
}
