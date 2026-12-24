import { and, desc, eq, isNull } from 'drizzle-orm';
import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
  preHandlerHookHandler,
} from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  loginSchema,
  signupSchema,
  type AuthResponse,
  type PredictionBucket,
  type PublicUser,
  type UserActivityDto,
  type UserRole,
} from '@krikbuzz/shared';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import {
  aiConversations,
  chatMessages,
  leaderboardEntries,
  matches,
  predictionResults,
  predictions,
  pushSubscriptions,
  userSessions,
  users,
} from '../db/schema.js';
import { hashPassword, runConstantTimeDummyVerify, verifyPassword } from '../auth/password.js';
import { extractBearerToken, verifyAccessTokenCompat } from '../routes/authHelpers.js';
import { AppError, isPgErrorCode } from '../lib/errors.js';
import { checkSlidingWindowRateLimit } from '../lib/rateLimit.js';
import { recordSecurityAudit, type SessionService } from '../services/securityService.js';

export const REFRESH_COOKIE_NAME = 'krikbuzz_rt';
export const SESSION_HINT_COOKIE_NAME = 'krikbuzz_has_session';

export interface AuthRouteDeps {
  db: AppDatabase;
  redis: Redis;
  env: AppEnv;
  sessionService: SessionService;
  allowedOrigins: Set<string>;
  authenticate: preHandlerHookHandler;
  rateLimitOverride?: {
    maxRequests: number;
    windowMs: number;
    keyPrefix?: string;
  };
}

const sessionIdParamSchema = z.object({
  sessionId: z.uuid('Invalid session ID format'),
});

const deleteAccountSchema = z.object({
  confirm: z.literal('DELETE'),
  password: z.string().min(1).max(128).optional(),
});

function toPublicUser(row: { id: string; email: string; name: string; role: string }): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as UserRole,
  };
}

export function shouldUseSecureCookies(env: AppEnv, request?: FastifyRequest): boolean {
  if (request) {
    const proto = request.protocol;
    const host = request.hostname.toLowerCase();
    const isLocalHttp = proto === 'http' && (host === 'localhost' || host === '127.0.0.1');
    if (isLocalHttp) return false;
    if (proto === 'https') return true;
  }
  return (
    env.NODE_ENV === 'production' &&
    (env.RENDER_EXTERNAL_URL.startsWith('https://') ||
      env.CORS_ORIGIN.split(',').some((o) => o.trim().startsWith('https://')))
  );
}

export function setRefreshCookie(
  reply: FastifyReply,
  refreshToken: string,
  env: AppEnv,
  request?: FastifyRequest,
): void {
  const secure = shouldUseSecureCookies(env, request);
  const maxAge = env.REFRESH_TOKEN_TTL_DAYS * 86_400;
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/api/auth',
    maxAge,
  });
  reply.setCookie(SESSION_HINT_COOKIE_NAME, '1', {
    httpOnly: false,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge,
  });
}

function clearRefreshCookie(reply: FastifyReply, env: AppEnv, request?: FastifyRequest): void {
  const secure = shouldUseSecureCookies(env, request);
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/api/auth',
  });
  reply.clearCookie(SESSION_HINT_COOKIE_NAME, {
    httpOnly: false,
    sameSite: 'lax',
    secure,
    path: '/',
  });
}

function assertSafeOriginIfPresent(request: FastifyRequest, allowedOrigins: Set<string>): void {
  const origin = request.headers.origin;
  if (!origin) return;
  if (!allowedOrigins.has(origin)) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Request origin is not permitted');
  }
}

export function createAuthRoutes(deps: AuthRouteDeps): FastifyPluginAsync {
  const maxRequests = deps.rateLimitOverride?.maxRequests ?? deps.env.AUTH_RATE_LIMIT_MAX;
  const windowMs = deps.rateLimitOverride?.windowMs ?? deps.env.AUTH_RATE_LIMIT_WINDOW_MS;
  const keyPrefix = deps.rateLimitOverride?.keyPrefix ?? 'rl:auth';

  return async (fastify) => {
    await Promise.resolve();

    fastify.post('/api/auth/signup', async (request, reply) => {
      const rate = await checkSlidingWindowRateLimit(
        deps.redis,
        `${keyPrefix}:signup:${request.ip}`,
        maxRequests,
        windowMs,
      );
      if (!rate.allowed) {
        reply.header('Retry-After', String(rate.retryAfterSeconds));
        await recordSecurityAudit(deps.db, {
          eventType: 'rate_limited',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { route: '/api/auth/signup' },
        });
        throw new AppError(
          429,
          'RATE_LIMITED',
          'Too many signup attempts. Please try again later.',
        );
      }

      const input = signupSchema.parse(request.body);
      const passwordHash = await hashPassword(input.password);

      try {
        const [created] = await deps.db
          .insert(users)
          .values({
            email: input.email,
            passwordHash,
            name: input.name,
            role: 'fan', // Unconditionally enforced server-side; client role values are ignored
          })
          .returning({
            id: users.id,
            email: users.email,
            name: users.name,
            role: users.role,
          });

        if (!created) {
          throw new AppError(500, 'USER_CREATE_FAILED', 'Unable to create user');
        }

        const publicUser = toPublicUser(created);
        const session = await deps.sessionService.createSession({
          user: { id: publicUser.id, email: publicUser.email, role: publicUser.role },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });

        await recordSecurityAudit(deps.db, {
          userId: publicUser.id,
          eventType: 'signup',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });

        setRefreshCookie(reply, session.refreshToken, deps.env, request);

        const payload: AuthResponse = { token: session.accessToken, user: publicUser };
        return reply.status(201).send(payload);
      } catch (err) {
        if (isPgErrorCode(err, '23505')) {
          throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
        }
        throw err;
      }
    });

    fastify.post('/api/auth/login', async (request, reply) => {
      const rate = await checkSlidingWindowRateLimit(
        deps.redis,
        `${keyPrefix}:login:${request.ip}`,
        maxRequests,
        windowMs,
      );
      if (!rate.allowed) {
        reply.header('Retry-After', String(rate.retryAfterSeconds));
        await recordSecurityAudit(deps.db, {
          eventType: 'rate_limited',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { route: '/api/auth/login' },
        });
        throw new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Please try again later.');
      }

      const input = loginSchema.parse(request.body);
      const [found] = await deps.db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          passwordHash: users.passwordHash,
        })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (!found || !found.passwordHash) {
        await runConstantTimeDummyVerify(input.password);
        await recordSecurityAudit(deps.db, {
          userId: found?.id ?? null,
          eventType: 'login_failed',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { reason: found ? 'oauth_only_account' : 'unknown_email' },
        });
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const validPassword = await verifyPassword(found.passwordHash, input.password);
      if (!validPassword) {
        await recordSecurityAudit(deps.db, {
          userId: found.id,
          eventType: 'login_failed',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { reason: 'wrong_password' },
        });
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const publicUser = toPublicUser(found);
      const session = await deps.sessionService.createSession({
        user: { id: publicUser.id, email: publicUser.email, role: publicUser.role },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });

      await recordSecurityAudit(deps.db, {
        userId: publicUser.id,
        eventType: 'login_success',
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
        metadata: { sessionId: session.sessionId },
      });

      setRefreshCookie(reply, session.refreshToken, deps.env, request);

      const payload: AuthResponse = { token: session.accessToken, user: publicUser };
      return reply.status(200).send(payload);
    });

    fastify.post('/api/auth/refresh', async (request, reply) => {
      assertSafeOriginIfPresent(request, deps.allowedOrigins);

      const rawRefreshToken = request.cookies[REFRESH_COOKIE_NAME];
      if (!rawRefreshToken) {
        throw new AppError(401, 'NO_REFRESH_COOKIE', 'No refresh session cookie provided');
      }

      try {
        const rotated = await deps.sessionService.rotateRefreshSession(
          rawRefreshToken,
          request.ip,
          request.headers['user-agent'],
        );
        setRefreshCookie(reply, rotated.refreshToken, deps.env, request);
        return reply.status(200).send({
          token: rotated.accessToken,
          user: rotated.user,
        });
      } catch (err) {
        clearRefreshCookie(reply, deps.env, request);
        throw err;
      }
    });

    fastify.post('/api/auth/logout', async (request, reply) => {
      const rawRefreshToken = request.cookies[REFRESH_COOKIE_NAME];
      const bearer = extractBearerToken(request.headers.authorization);
      const claims = bearer ? verifyAccessTokenCompat(bearer, deps.env.JWT_SECRET) : null;

      await deps.sessionService.revokeByRefreshTokenOrJti({
        rawRefreshToken,
        jti: claims?.jti,
        userId: claims?.id,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });

      clearRefreshCookie(reply, deps.env, request);
      return reply.status(200).send({ loggedOut: true });
    });

    fastify.post(
      '/api/auth/logout-all',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const revokedCount = await deps.sessionService.revokeAllForUser(
          authUser.id,
          'logout_all',
          request.ip,
          request.headers['user-agent'],
        );

        clearRefreshCookie(reply, deps.env, request);
        return reply.status(200).send({ revokedCount });
      },
    );

    fastify.get(
      '/api/auth/sessions',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const sessions = await deps.sessionService.listUserSessions(authUser.id, authUser.jti);
        return reply.status(200).send({ sessions });
      },
    );

    fastify.delete<{ Params: { sessionId: string } }>(
      '/api/auth/sessions/:sessionId',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const { sessionId } = sessionIdParamSchema.parse(request.params);
        const revoked = await deps.sessionService.revokeSessionById({
          sessionId,
          userId: authUser.id,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });

        if (!revoked) {
          throw new AppError(404, 'SESSION_NOT_FOUND', 'Active session not found');
        }

        return reply.status(200).send({ revoked: true });
      },
    );

    fastify.get('/api/auth/me', { preHandler: [deps.authenticate] }, async (request, reply) => {
      const authUser = request.authUser;
      if (!authUser) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const [found] = await deps.db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          passwordHash: users.passwordHash,
          googleSub: users.googleSub,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, authUser.id))
        .limit(1);

      if (!found) {
        throw new AppError(401, 'UNAUTHORIZED', 'User account no longer exists');
      }

      return reply.status(200).send({
        user: toPublicUser(found),
        authProfile: {
          hasPassword: Boolean(found.passwordHash),
          googleLinked: Boolean(found.googleSub),
          avatarUrl: found.avatarUrl ?? null,
        },
      });
    });

    fastify.get(
      '/api/auth/activity',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const [leaderboardRows, predRows, chatRows, convRows, pushRows, sessionRows] =
          await Promise.all([
            deps.db
              .select({
                totalPoints: leaderboardEntries.totalPoints,
                exactHits: leaderboardEntries.exactHits,
                adjacentHits: leaderboardEntries.adjacentHits,
                predictionsCount: leaderboardEntries.predictionsCount,
              })
              .from(leaderboardEntries)
              .where(eq(leaderboardEntries.userId, authUser.id)),
            deps.db
              .select({
                id: predictions.id,
                matchId: predictions.matchId,
                matchTitle: matches.title,
                cycleNumber: predictions.cycleNumber,
                inningsNumber: predictions.inningsNumber,
                overNumber: predictions.overNumber,
                bucket: predictions.bucket,
                status: predictions.status,
                pointsAwarded: predictionResults.pointsAwarded,
                outcome: predictionResults.outcome,
                createdAt: predictions.createdAt,
              })
              .from(predictions)
              .innerJoin(matches, eq(matches.id, predictions.matchId))
              .leftJoin(predictionResults, eq(predictionResults.predictionId, predictions.id))
              .where(eq(predictions.userId, authUser.id))
              .orderBy(desc(predictions.createdAt))
              .limit(12),
            deps.db
              .select({ id: chatMessages.id })
              .from(chatMessages)
              .where(eq(chatMessages.userId, authUser.id)),
            deps.db
              .select({
                id: aiConversations.id,
                matchId: aiConversations.matchId,
                matchTitle: matches.title,
                title: aiConversations.title,
                updatedAt: aiConversations.updatedAt,
              })
              .from(aiConversations)
              .innerJoin(matches, eq(matches.id, aiConversations.matchId))
              .where(eq(aiConversations.userId, authUser.id))
              .orderBy(desc(aiConversations.updatedAt))
              .limit(4),
            deps.db
              .select({ id: pushSubscriptions.id })
              .from(pushSubscriptions)
              .where(eq(pushSubscriptions.userId, authUser.id)),
            deps.db
              .select({ id: userSessions.id })
              .from(userSessions)
              .where(and(eq(userSessions.userId, authUser.id), isNull(userSessions.revokedAt))),
          ]);

        const totalPoints = leaderboardRows.reduce((sum, r) => sum + r.totalPoints, 0);
        const exactHits = leaderboardRows.reduce((sum, r) => sum + r.exactHits, 0);
        const adjacentHits = leaderboardRows.reduce((sum, r) => sum + r.adjacentHits, 0);
        const settledCount = predRows.filter((p) => p.status === 'settled').length;

        const payload: UserActivityDto = {
          predictionStats: {
            totalPredictions: Math.max(
              leaderboardRows.reduce((sum, r) => sum + r.predictionsCount, 0),
              predRows.length,
            ),
            settledCount,
            exactHits,
            adjacentHits,
            totalPoints,
          },
          recentPredictions: predRows.slice(0, 5).map((p) => ({
            id: p.id,
            matchId: p.matchId,
            matchTitle: p.matchTitle,
            cycleNumber: p.cycleNumber,
            inningsNumber: p.inningsNumber,
            overNumber: p.overNumber,
            bucket: p.bucket as PredictionBucket,
            status: p.status as 'pending' | 'settled' | 'void',
            pointsAwarded: p.pointsAwarded ?? null,
            outcome: (p.outcome as 'exact' | 'adjacent' | 'miss' | 'void' | null) ?? null,
            createdAt: p.createdAt.toISOString(),
          })),
          chatMessagesCount: chatRows.length,
          recentConversations: convRows.map((c) => ({
            id: c.id,
            matchId: c.matchId,
            matchTitle: c.matchTitle,
            title: c.title,
            updatedAt: c.updatedAt.toISOString(),
          })),
          activePushAlertsCount: pushRows.length,
          activeSessionsCount: sessionRows.length,
        };

        return reply.status(200).send(payload);
      },
    );

    fastify.get('/api/auth/export', { preHandler: [deps.authenticate] }, async (request, reply) => {
      const authUser = request.authUser;
      if (!authUser) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const [found] = await deps.db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, authUser.id))
        .limit(1);

      if (!found) {
        throw new AppError(401, 'UNAUTHORIZED', 'User account no longer exists');
      }

      const [userPredictions, userChat, sessions] = await Promise.all([
        deps.db
          .select({
            id: predictions.id,
            matchId: predictions.matchId,
            inningsNumber: predictions.inningsNumber,
            overNumber: predictions.overNumber,
            bucket: predictions.bucket,
            status: predictions.status,
            createdAt: predictions.createdAt,
          })
          .from(predictions)
          .where(eq(predictions.userId, authUser.id)),
        deps.db
          .select({
            id: chatMessages.id,
            matchId: chatMessages.matchId,
            text: chatMessages.text,
            createdAt: chatMessages.createdAt,
          })
          .from(chatMessages)
          .where(eq(chatMessages.userId, authUser.id)),
        deps.sessionService.listUserSessions(authUser.id, authUser.jti),
      ]);

      await recordSecurityAudit(deps.db, {
        userId: authUser.id,
        eventType: 'account_exported',
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });

      return reply.status(200).send({
        exportedAt: new Date().toISOString(),
        user: {
          ...toPublicUser(found),
          createdAt: found.createdAt.toISOString(),
        },
        predictions: userPredictions,
        chatMessages: userChat,
        sessions,
      });
    });

    fastify.delete(
      '/api/auth/account',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const input = deleteAccountSchema.parse(request.body);
        const [found] = await deps.db
          .select({
            id: users.id,
            role: users.role,
            passwordHash: users.passwordHash,
          })
          .from(users)
          .where(eq(users.id, authUser.id))
          .limit(1);

        if (!found) {
          throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
        }

        if (found.role === 'admin') {
          throw new AppError(
            403,
            'ADMIN_SELF_DELETE_BLOCKED',
            'Admin accounts cannot be self-deleted via public API',
          );
        }

        if (found.passwordHash) {
          if (!input.password) {
            throw new AppError(
              400,
              'PASSWORD_REQUIRED',
              'Current password required to delete account',
            );
          }
          const ok = await verifyPassword(found.passwordHash, input.password);
          if (!ok) {
            throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect password');
          }
        }

        await deps.sessionService.revokeAllForUser(
          authUser.id,
          'account_deleted',
          request.ip,
          request.headers['user-agent'],
        );

        await deps.db.delete(users).where(eq(users.id, authUser.id));
        clearRefreshCookie(reply, deps.env, request);

        return reply.status(200).send({ deleted: true });
      },
    );
  };
}
