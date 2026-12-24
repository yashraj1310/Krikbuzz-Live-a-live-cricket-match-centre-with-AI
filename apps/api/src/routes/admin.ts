import { desc } from 'drizzle-orm';
import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { createMatchFormatSchema } from '@krikbuzz/shared';
import type { AIQuotaManager } from '../ai/quotaManager.js';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import { adminActions, moderationRecords } from '../db/schema.js';
import type { WsHub } from '../realtime/wsHub.js';
import { createCustomMatch } from '../services/matchQueries.js';
import { listSecurityAuditLogs, recordSecurityAudit } from '../services/securityService.js';

export interface AdminRouteDeps {
  db: AppDatabase;
  env: AppEnv;
  wsHub: WsHub;
  quotaManager: AIQuotaManager;
  authenticate: preHandlerHookHandler;
  requireAdmin: preHandlerHookHandler;
}

export function createAdminRoutes(deps: AdminRouteDeps): FastifyPluginAsync {
  return async (fastify) => {
    await Promise.resolve();

    fastify.get(
      '/api/admin/status',
      { preHandler: [deps.authenticate, deps.requireAdmin] },
      async (request, reply) => {
        const aiQuota = await deps.quotaManager.getStatus();
        return reply.status(200).send({
          status: 'ok',
          role: request.authUser?.role ?? 'admin',
          aiProvider: deps.env.AI_PROVIDER,
          demoOversPerInnings: deps.env.DEMO_OVERS_PER_INNINGS,
          wsConnectedClients: deps.wsHub.getConnectedCount(),
          aiQuota,
        });
      },
    );

    fastify.post(
      '/api/admin/matches',
      { preHandler: [deps.authenticate, deps.requireAdmin] },
      async (request, reply) => {
        const input = createMatchFormatSchema.parse(request.body);
        const match = await createCustomMatch(
          deps.db,
          input,
          request.authUser?.id ?? 'unknown-admin',
        );

        if (request.authUser) {
          await deps.db.insert(adminActions).values({
            adminUserId: request.authUser.id,
            matchId: match.id,
            action: 'create_match',
            payloadJson: { format: match.format, oversPerInnings: match.oversPerInnings },
          });
          await recordSecurityAudit(deps.db, {
            userId: request.authUser.id,
            eventType: 'admin_action',
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'],
            metadata: { action: 'create_match', matchId: match.id, format: match.format },
          });
        }

        return reply.status(201).send({ match });
      },
    );

    fastify.get(
      '/api/admin/moderation',
      { preHandler: [deps.authenticate, deps.requireAdmin] },
      async (_request, reply) => {
        const records = await deps.db
          .select({
            id: moderationRecords.id,
            matchId: moderationRecords.matchId,
            decision: moderationRecords.decision,
            reason: moderationRecords.reason,
            detector: moderationRecords.detector,
            createdAt: moderationRecords.createdAt,
          })
          .from(moderationRecords)
          .orderBy(desc(moderationRecords.createdAt))
          .limit(50);

        return reply.status(200).send({
          records: records.map((r) => ({
            ...r,
            createdAt: r.createdAt.toISOString(),
          })),
        });
      },
    );

    fastify.get(
      '/api/admin/audit-logs',
      { preHandler: [deps.authenticate, deps.requireAdmin] },
      async (_request, reply) => {
        const logs = await listSecurityAuditLogs(deps.db, 60);
        return reply.status(200).send({ logs });
      },
    );
  };
}
