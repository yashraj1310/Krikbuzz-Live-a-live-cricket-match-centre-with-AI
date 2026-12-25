import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { deliveryInputSchema, type DeliveryInput } from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { adminActions } from '../db/schema.js';
import { bowlDelivery } from '../engine/matchEngine.js';
import { AppError } from '../lib/errors.js';
import type { OutboxPublisher } from '../realtime/outboxPublisher.js';
import { recordSecurityAudit } from '../services/securityService.js';
import {
  getBallsSince,
  getMatchFullScorecard,
  getMatchSummary,
  listMatchSummaries,
} from '../services/matchQueries.js';

export interface MatchRouteDeps {
  db: AppDatabase;
  outboxPublisher: OutboxPublisher;
  authenticate: preHandlerHookHandler;
  requireAdmin: preHandlerHookHandler;
  onMatchViewed?: (matchId: string) => void;
}

const sinceQuerySchema = z.object({
  since: z.string().regex(/^\d+$/, 'since must be a non-negative integer').optional(),
});

function parseSimulateBody(body: unknown): DeliveryInput | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'BAD_REQUEST', 'Simulation payload must be a JSON object');
  }
  if (Object.keys(body).length === 0) {
    return undefined;
  }
  return deliveryInputSchema.parse(body);
}

export function createMatchRoutes(deps: MatchRouteDeps): FastifyPluginAsync {
  return async (fastify) => {
    await Promise.resolve();

    fastify.get('/api/matches', async (_request, reply) => {
      const matchesList = await listMatchSummaries(deps.db);
      return reply.status(200).send({ matches: matchesList });
    });

    fastify.get<{ Params: { id: string } }>('/api/matches/:id', async (request, reply) => {
      deps.onMatchViewed?.(request.params.id);
      const scorecard = await getMatchFullScorecard(deps.db, request.params.id);
      return reply.status(200).send(scorecard);
    });

    fastify.get<{ Params: { id: string }; Querystring: { since?: string } }>(
      '/api/matches/:id/balls',
      async (request, reply) => {
        deps.onMatchViewed?.(request.params.id);
        const parsedQuery = sinceQuerySchema.parse(request.query);
        const sinceSeq = parsedQuery.since ? Number.parseInt(parsedQuery.since, 10) : 0;
        const ballList = await getBallsSince(deps.db, request.params.id, sinceSeq);
        return reply.status(200).send({ balls: ballList });
      },
    );

    fastify.post<{ Params: { id: string } }>(
      '/api/matches/:id/simulate',
      { preHandler: [deps.authenticate, deps.requireAdmin] },
      async (request, reply) => {
        deps.onMatchViewed?.(request.params.id);
        const deliveryInput = parseSimulateBody(request.body);
        const committed = await bowlDelivery(deps.db, request.params.id, deliveryInput, 'admin');

        if (request.authUser) {
          await deps.db.insert(adminActions).values({
            adminUserId: request.authUser.id,
            matchId: request.params.id,
            action: 'simulate_ball',
            payloadJson: {
              seq: committed.ballEvent.seq,
              input: deliveryInput ?? 'random',
            },
          });
          await recordSecurityAudit(deps.db, {
            userId: request.authUser.id,
            eventType: 'admin_action',
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'],
            metadata: {
              action: 'simulate_ball',
              matchId: request.params.id,
              seq: committed.ballEvent.seq,
            },
          });
        }

        await deps.outboxPublisher.publishByIds(committed.outboxEventIds);
        const matchSummary = await getMatchSummary(deps.db, request.params.id);

        return reply.status(201).send({
          ball: committed.ballEvent,
          match: matchSummary,
        });
      },
    );
  };
}
