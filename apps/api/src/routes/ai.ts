import { and, asc, desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  askQuestionSchema,
  type AiConversationDto,
  type InningsSummaryDto,
} from '@krikbuzz/shared';
import { answerMatchQuestionGrounded } from '../ai/askMatchService.js';
import type { AIQuotaManager } from '../ai/quotaManager.js';
import type { AIProvider } from '../ai/types.js';
import type { AppDatabase } from '../db/client.js';
import { aiConversations, aiMessages, inningsSummaries, matches } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { checkSlidingWindowRateLimit } from '../lib/rateLimit.js';
import { matchExists } from '../services/matchQueries.js';

const ASK_RATE_LIMIT_MAX = 10;
const ASK_RATE_LIMIT_WINDOW_MS = 60_000;

export interface AiRouteDeps {
  db: AppDatabase;
  redis: Redis;
  getAiProvider: () => AIProvider;
  quotaManager: AIQuotaManager;
  authenticate: preHandlerHookHandler;
  askRateLimitPrefix?: string;
}

const convParamSchema = z.object({
  id: z.string().min(1),
  conversationId: z.uuid(),
});

async function persistAskExchange(params: {
  db: AppDatabase;
  userId: string;
  matchId: string;
  conversationId?: string;
  question: string;
  answer: string;
  grounded: boolean;
  refused: boolean;
}): Promise<string> {
  let targetConvId = params.conversationId;

  if (targetConvId) {
    const [existing] = await params.db
      .select({ id: aiConversations.id })
      .from(aiConversations)
      .where(
        and(
          eq(aiConversations.id, targetConvId),
          eq(aiConversations.userId, params.userId),
          eq(aiConversations.matchId, params.matchId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    }

    await params.db
      .update(aiConversations)
      .set({ updatedAt: new Date() })
      .where(eq(aiConversations.id, targetConvId));
  } else {
    const [created] = await params.db
      .insert(aiConversations)
      .values({
        userId: params.userId,
        matchId: params.matchId,
        title: params.question.slice(0, 72),
      })
      .returning({ id: aiConversations.id });

    if (!created) {
      throw new AppError(500, 'CONVERSATION_CREATE_FAILED', 'Unable to save conversation');
    }
    targetConvId = created.id;
  }

  await params.db.insert(aiMessages).values([
    {
      conversationId: targetConvId,
      role: 'user',
      content: params.question,
      grounded: true,
      refused: false,
    },
    {
      conversationId: targetConvId,
      role: 'assistant',
      content: params.answer,
      grounded: params.grounded,
      refused: params.refused,
    },
  ]);

  return targetConvId;
}

export function createAiRoutes(deps: AiRouteDeps): FastifyPluginAsync {
  const rlPrefix = deps.askRateLimitPrefix ?? 'rl:ask';

  return async (fastify) => {
    await Promise.resolve();

    fastify.post<{ Params: { id: string } }>(
      '/api/matches/:id/ask',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const input = askQuestionSchema.parse(request.body);
        const rate = await checkSlidingWindowRateLimit(
          deps.redis,
          `${rlPrefix}:${request.params.id}:${authUser.id}`,
          ASK_RATE_LIMIT_MAX,
          ASK_RATE_LIMIT_WINDOW_MS,
        );
        if (!rate.allowed) {
          reply.header('Retry-After', String(rate.retryAfterSeconds));
          throw new AppError(429, 'RATE_LIMITED', 'Too many Ask the Match requests');
        }

        const result = await answerMatchQuestionGrounded({
          db: deps.db,
          aiProvider: deps.getAiProvider(),
          quotaManager: deps.quotaManager,
          matchId: request.params.id,
          question: input.question,
        });

        const conversationId = await persistAskExchange({
          db: deps.db,
          userId: authUser.id,
          matchId: request.params.id,
          conversationId: input.conversationId,
          question: input.question,
          answer: result.answer,
          grounded: result.grounded,
          refused: result.refused,
        });

        return reply.status(200).send({
          ...result,
          conversationId,
        });
      },
    );

    fastify.post<{ Params: { id: string } }>(
      '/api/matches/:id/ask/stream',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const input = askQuestionSchema.parse(request.body);
        const rate = await checkSlidingWindowRateLimit(
          deps.redis,
          `${rlPrefix}:${request.params.id}:${authUser.id}`,
          ASK_RATE_LIMIT_MAX,
          ASK_RATE_LIMIT_WINDOW_MS,
        );
        if (!rate.allowed) {
          reply.header('Retry-After', String(rate.retryAfterSeconds));
          throw new AppError(429, 'RATE_LIMITED', 'Too many Ask the Match requests');
        }

        const result = await answerMatchQuestionGrounded({
          db: deps.db,
          aiProvider: deps.getAiProvider(),
          quotaManager: deps.quotaManager,
          matchId: request.params.id,
          question: input.question,
        });

        const conversationId = await persistAskExchange({
          db: deps.db,
          userId: authUser.id,
          matchId: request.params.id,
          conversationId: input.conversationId,
          question: input.question,
          answer: result.answer,
          grounded: result.grounded,
          refused: result.refused,
        });

        reply.raw.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        });

        const words = result.answer.split(/(\s+)/);
        for (const chunk of words) {
          reply.raw.write(`data: ${JSON.stringify({ type: 'chunk', delta: chunk })}\n\n`);
        }
        reply.raw.write(`data: ${JSON.stringify({ type: 'done', ...result, conversationId })}\n\n`);
        reply.raw.end();
        return reply;
      },
    );

    fastify.get<{ Params: { id: string } }>(
      '/api/matches/:id/ask/conversations',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const convRows = await deps.db
          .select()
          .from(aiConversations)
          .where(
            and(
              eq(aiConversations.userId, authUser.id),
              eq(aiConversations.matchId, request.params.id),
            ),
          )
          .orderBy(desc(aiConversations.updatedAt))
          .limit(10);

        const conversations: AiConversationDto[] = await Promise.all(
          convRows.map(async (conv) => {
            const msgRows = await deps.db
              .select()
              .from(aiMessages)
              .where(eq(aiMessages.conversationId, conv.id))
              .orderBy(asc(aiMessages.createdAt))
              .limit(30);

            return {
              id: conv.id,
              matchId: conv.matchId,
              title: conv.title,
              updatedAt: conv.updatedAt.toISOString(),
              messages: msgRows.map((m) => ({
                id: m.id,
                role: m.role as 'user' | 'assistant',
                content: m.content,
                grounded: m.grounded,
                refused: m.refused,
                createdAt: m.createdAt.toISOString(),
              })),
            };
          }),
        );

        return reply.status(200).send({ conversations });
      },
    );

    fastify.delete<{ Params: { id: string; conversationId: string } }>(
      '/api/matches/:id/ask/conversations/:conversationId',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const parsed = convParamSchema.parse(request.params);
        const deleted = await deps.db
          .delete(aiConversations)
          .where(
            and(
              eq(aiConversations.id, parsed.conversationId),
              eq(aiConversations.userId, authUser.id),
              eq(aiConversations.matchId, parsed.id),
            ),
          )
          .returning({ id: aiConversations.id });

        if (deleted.length === 0) {
          throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
        }

        return reply.status(200).send({ deleted: true });
      },
    );

    fastify.get<{ Params: { id: string } }>(
      '/api/matches/:id/summaries',
      async (request, reply) => {
        const matchId = request.params.id;
        const exists = await matchExists(deps.db, matchId);
        if (!exists) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
        }

        const [matchRow] = await deps.db
          .select({ cycleNumber: matches.cycleNumber })
          .from(matches)
          .where(eq(matches.id, matchId))
          .limit(1);

        const rows = await deps.db
          .select()
          .from(inningsSummaries)
          .where(
            and(
              eq(inningsSummaries.matchId, matchId),
              eq(inningsSummaries.cycleNumber, matchRow?.cycleNumber ?? 1),
            ),
          )
          .orderBy(asc(inningsSummaries.inningsNumber));

        const summaries: InningsSummaryDto[] = rows.map((row) => ({
          id: row.id,
          matchId: row.matchId,
          cycleNumber: row.cycleNumber,
          inningsNumber: row.inningsNumber as 1 | 2,
          status: row.status as InningsSummaryDto['status'],
          highlights: row.highlightsJson ?? null,
          provider: row.provider ?? null,
          model: row.model ?? null,
          createdAt: row.createdAt.toISOString(),
        }));

        return reply.status(200).send({ summaries });
      },
    );
  };
}
