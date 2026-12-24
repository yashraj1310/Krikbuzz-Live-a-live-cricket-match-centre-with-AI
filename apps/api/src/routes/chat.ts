import { desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { createChatMessageSchema, type ChatMessageDto } from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { chatMessages, outboxEvents, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { checkSlidingWindowRateLimit } from '../lib/rateLimit.js';
import type { ChatModerationService } from '../moderation/moderationService.js';
import type { OutboxPublisher } from '../realtime/outboxPublisher.js';
import { matchExists } from '../services/matchQueries.js';

const CHAT_RATE_LIMIT_MAX = 5;
const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

const chatHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export interface ChatRouteDeps {
  db: AppDatabase;
  redis: Redis;
  moderationService: ChatModerationService;
  outboxPublisher: OutboxPublisher;
  authenticate: preHandlerHookHandler;
  rateLimitPrefix?: string;
}

export function createChatRoutes(deps: ChatRouteDeps): FastifyPluginAsync {
  const rlPrefix = deps.rateLimitPrefix ?? 'rl:chat';

  return async (fastify) => {
    await Promise.resolve();

    fastify.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
      '/api/matches/:id/chat',
      async (request, reply) => {
        const exists = await matchExists(deps.db, request.params.id);
        if (!exists) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${request.params.id}" not found`);
        }

        const parsedQuery = chatHistoryQuerySchema.parse(request.query);
        const limit = parsedQuery.limit ?? 50;

        const rows = await deps.db
          .select({
            id: chatMessages.id,
            matchId: chatMessages.matchId,
            userId: chatMessages.userId,
            userName: chatMessages.userName,
            text: chatMessages.text,
            createdAt: chatMessages.createdAt,
          })
          .from(chatMessages)
          .where(eq(chatMessages.matchId, request.params.id))
          .orderBy(desc(chatMessages.createdAt))
          .limit(limit);

        const chronological: ChatMessageDto[] = rows.reverse().map((r) => ({
          id: r.id,
          matchId: r.matchId,
          userId: r.userId,
          userName: r.userName,
          text: r.text,
          createdAt: r.createdAt.toISOString(),
        }));

        return reply.status(200).send({ messages: chronological });
      },
    );

    fastify.post<{ Params: { id: string } }>(
      '/api/matches/:id/chat',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const matchId = request.params.id;
        const exists = await matchExists(deps.db, matchId);
        if (!exists) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
        }

        const input = createChatMessageSchema.parse(request.body);

        // Enforce 5 msgs / 10s sliding window BEFORE moderation so abuse attempts also consume rate limit
        const rate = await checkSlidingWindowRateLimit(
          deps.redis,
          `${rlPrefix}:${matchId}:${authUser.id}`,
          CHAT_RATE_LIMIT_MAX,
          CHAT_RATE_LIMIT_WINDOW_MS,
        );
        if (!rate.allowed) {
          reply.header('Retry-After', String(rate.retryAfterSeconds));
          throw new AppError(
            429,
            'RATE_LIMITED',
            `Rate limit exceeded: max ${CHAT_RATE_LIMIT_MAX} messages per 10 seconds`,
          );
        }

        const moderation = await deps.moderationService.moderateMessage({
          db: deps.db,
          matchId,
          userId: authUser.id,
          text: input.text,
        });

        if (moderation.blocked) {
          throw new AppError(422, 'MODERATION_BLOCKED', moderation.reason);
        }

        const [userRow] = await deps.db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, authUser.id))
          .limit(1);

        const displayName = userRow?.name ?? 'Fan';

        const committed = await deps.db.transaction(async (tx) => {
          const [insertedMsg] = await tx
            .insert(chatMessages)
            .values({
              matchId,
              userId: authUser.id,
              userName: displayName,
              text: input.text,
            })
            .returning();

          if (!insertedMsg) {
            throw new AppError(500, 'CHAT_CREATE_FAILED', 'Unable to save chat message');
          }

          const messageDto: ChatMessageDto = {
            id: insertedMsg.id,
            matchId: insertedMsg.matchId,
            userId: insertedMsg.userId,
            userName: insertedMsg.userName,
            text: insertedMsg.text,
            createdAt: insertedMsg.createdAt.toISOString(),
          };

          const [outboxRow] = await tx
            .insert(outboxEvents)
            .values({
              matchId,
              eventType: 'chat',
              seq: null,
              payloadJson: {
                type: 'chat',
                ...messageDto,
              },
            })
            .returning({ id: outboxEvents.id });

          return {
            messageDto,
            outboxIds: outboxRow ? [outboxRow.id] : [],
          };
        });

        await deps.outboxPublisher.publishByIds(committed.outboxIds);

        return reply.status(201).send({ message: committed.messageDto });
      },
    );
  };
}
