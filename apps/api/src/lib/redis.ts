import { Redis } from 'ioredis';

export function createRedisClient(redisUrl: string): Redis {
  const useTls = redisUrl.trim().toLowerCase().startsWith('rediss://');
  const client = new Redis(redisUrl, {
    ...(useTls ? { tls: { rejectUnauthorized: false } } : {}),
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  client.on('error', (err) => {
    // Prevent unhandled EventEmitter errors from crashing the process; health/ops monitor connection state.
    if (process.env.NODE_ENV !== 'test') {
      console.error('[redis] connection error:', err.message);
    }
  });

  return client;
}
