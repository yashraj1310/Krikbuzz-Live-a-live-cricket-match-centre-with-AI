import crypto from 'node:crypto';
import type { Redis } from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  currentCount: number;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxReq = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
local count = redis.call('ZCARD', key)

if count >= maxReq then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestScore = tonumber(oldest[2]) or now
  local retryMs = math.max(1000, windowMs - (now - oldestScore))
  return { 0, 0, math.ceil(retryMs / 1000), count }
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return { 1, maxReq - (count + 1), 0, count + 1 }
`;

export async function checkSlidingWindowRateLimit(
  redis: Redis,
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const member = `${now}:${crypto.randomUUID()}`;
  const raw = (await redis.eval(
    SLIDING_WINDOW_LUA,
    1,
    key,
    String(now),
    String(windowMs),
    String(maxRequests),
    member,
  )) as [number, number, number, number];

  return {
    allowed: raw[0] === 1,
    remaining: raw[1],
    retryAfterSeconds: raw[2],
    currentCount: raw[3],
  };
}
