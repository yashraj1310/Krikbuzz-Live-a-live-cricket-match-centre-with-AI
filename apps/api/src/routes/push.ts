import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { pushSubscriptionSchema, pushUnsubscribeSchema } from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { AppError } from '../lib/errors.js';
import { matchExists } from '../services/matchQueries.js';
import type { WicketPushService } from '../services/pushService.js';

export interface PushRouteDeps {
  db: AppDatabase;
  pushService: WicketPushService;
  authenticate: preHandlerHookHandler;
}

export function createPushRoutes(deps: PushRouteDeps): FastifyPluginAsync {
  return async (fastify) => {
    await Promise.resolve();

    fastify.get('/api/push/vapid-public-key', async (_request, reply) => {
      return reply.status(200).send({
        enabled: deps.pushService.isEnabled(),
        publicKey: deps.pushService.getPublicKey(),
      });
    });

    fastify.post(
      '/api/push/subscribe',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        if (!deps.pushService.isEnabled()) {
          throw new AppError(
            503,
            'PUSH_NOT_CONFIGURED',
            'VAPID push notifications are not configured on this server',
          );
        }

        const input = pushSubscriptionSchema.parse(request.body);
        const exists = await matchExists(deps.db, input.matchId);
        if (!exists) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${input.matchId}" not found`);
        }

        await deps.pushService.subscribe(authUser.id, input);

        return reply.status(201).send({
          subscribed: true,
          matchId: input.matchId,
          endpoint: input.subscription.endpoint,
        });
      },
    );

    fastify.delete(
      '/api/push/subscribe',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const input = pushUnsubscribeSchema.parse(request.body);
        const unsubscribed = await deps.pushService.unsubscribe(authUser.id, input.endpoint);

        return reply.status(200).send({ unsubscribed });
      },
    );
  };
}
