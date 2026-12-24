import type { FastifyPluginAsync } from 'fastify';
import type { Redis } from 'ioredis';
import type { DbConnection } from '../db/client.js';

export interface HealthRouteDeps {
  dbConn: DbConnection;
  redis: Redis;
}

export function createHealthRoutes(deps: HealthRouteDeps): FastifyPluginAsync {
  return async (fastify) => {
    await Promise.resolve();
    fastify.get('/api/health', async (_request, reply) => {
      let dbOk = false;
      let redisOk = false;

      try {
        await deps.dbConn.pool.query('SELECT 1');
        dbOk = true;
      } catch {
        // Keep dbOk = false
      }

      try {
        const pong = await deps.redis.ping();
        redisOk = pong === 'PONG';
      } catch {
        // Keep redisOk = false
      }

      if (!dbOk) {
        return reply.status(503).send({
          status: 'degraded',
          checks: {
            db: 'error',
            redis: redisOk ? 'ok' : 'error',
          },
        });
      }

      return reply.status(200).send({
        status: 'ok',
        checks: {
          db: 'ok',
          redis: redisOk ? 'ok' : 'degraded',
        },
      });
    });
  };
}
