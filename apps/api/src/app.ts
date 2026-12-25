import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { ZodError } from 'zod';
import { attachOutboxAIHooks, BallCommentaryWorker, InningsSummaryWorker } from './ai/aiWorkers.js';
import { createAIProvider } from './ai/providers.js';
import { AIQuotaManager } from './ai/quotaManager.js';
import { AIProviderError, type AIProvider } from './ai/types.js';
import { loadEnv, type AppEnv } from './config/env.js';
import { createDbConnection, type DbConnection } from './db/client.js';
import { createAuthGuards } from './auth/middleware.js';
import { AppError } from './lib/errors.js';
import { createRedisClient } from './lib/redis.js';
import { ChatModerationService } from './moderation/moderationService.js';
import { OutboxPublisher } from './realtime/outboxPublisher.js';
import { createMatchPubSubSubscriber } from './realtime/pubsub.js';
import { WsHub } from './realtime/wsHub.js';
import { createAdminRoutes } from './routes/admin.js';
import { createAiRoutes } from './routes/ai.js';
import { createAuthRoutes } from './routes/auth.js';
import { createGoogleOAuthRoutes, type GoogleOAuthClient } from './routes/authOauth.js';
import { createChatRoutes } from './routes/chat.js';
import { createHealthRoutes } from './routes/health.js';
import { createMatchRoutes } from './routes/matches.js';
import { createPlayerRoutes } from './routes/players.js';
import { createPredictionRoutes } from './routes/predictions.js';
import { createPushRoutes } from './routes/push.js';
import { WicketPushService, type PushTransport } from './services/pushService.js';
import { recordSecurityAudit, SessionService } from './services/securityService.js';
import { DemoSimulator } from './simulator/demoSimulator.js';

export interface BuildAppOptions {
  env?: AppEnv;
  dbConn?: DbConnection;
  redis?: Redis;
  logger?: boolean;
  enableSimulator?: boolean;
  enableOutboxSweeper?: boolean;
  enableAiWorkers?: boolean;
  aiProvider?: AIProvider;
  pushTransport?: PushTransport;
  googleOAuthClient?: GoogleOAuthClient;
  aiQuotaKeyPrefix?: string;
  askRateLimitPrefix?: string;
  chatRateLimitPrefix?: string;
  authRateLimitOverride?: {
    maxRequests: number;
    windowMs: number;
    keyPrefix?: string;
  };
}

export interface BuiltApp {
  app: FastifyInstance;
  env: AppEnv;
  dbConn: DbConnection;
  redis: Redis;
  wsHub: WsHub;
  outboxPublisher: OutboxPublisher;
  moderationService: ChatModerationService;
  quotaManager: AIQuotaManager;
  commentaryWorker: BallCommentaryWorker;
  summaryWorker: InningsSummaryWorker;
  pushService: WicketPushService;
  sessionService: SessionService;
  simulator: DemoSimulator | null;
  setAIProvider: (provider: AIProvider) => void;
  close: () => Promise<void>;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<BuiltApp> {
  const env = options.env ?? loadEnv();
  const ownsDb = !options.dbConn;
  const ownsRedis = !options.redis;
  const dbConn = options.dbConn ?? createDbConnection(env.DATABASE_URL);
  const redis = options.redis ?? createRedisClient(env.REDIS_URL);

  const app = Fastify({
    trustProxy: true,
    rewriteUrl: (req) => {
      const url = req.url ?? '/';
      if (url === '/api/v1' || url.startsWith('/api/v1/')) {
        return '/api' + url.slice('/api/v1'.length);
      }
      return url;
    },
    logger:
      options.logger === false
        ? false
        : {
            level: env.NODE_ENV === 'production' ? 'info' : 'debug',
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                '*.password',
                '*.passwordHash',
                '*.token',
                '*.refreshToken',
              ],
              censor: '[REDACTED]',
            },
          },
    bodyLimit: 64 * 1024, // 64 KB default JSON limit
  });

  // Tolerate empty JSON POST bodies (e.g., POST /api/matches/:id/simulate with Content-Type: application/json)
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const raw = typeof body === 'string' ? body.trim() : '';
    if (raw === '') {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      const parseErr = err instanceof Error ? err : new Error('Invalid JSON payload');
      (parseErr as Error & { statusCode?: number }).statusCode = 400;
      done(parseErr, undefined);
    }
  });

  const allowedOrigins = new Set(
    [...env.CORS_ORIGIN.split(','), ...(env.RENDER_EXTERNAL_URL ? [env.RENDER_EXTERNAL_URL] : [])]
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => origin.length > 0),
  );

  const cookieSecret =
    env.COOKIE_SECRET.trim().length >= 16
      ? env.COOKIE_SECRET
      : crypto.createHmac('sha256', env.JWT_SECRET).update('krikbuzz-cookie-key').digest('hex');

  await app.register(cookie, {
    secret: cookieSecret,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https://lh3.googleusercontent.com'],
        connectSrc: ["'self'", 'ws:', 'wss:', ...allowedOrigins],
      },
    },
  });

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      callback(null, allowedOrigins.has(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.message,
        code: error.code,
        ...(error.details !== undefined ? { details: error.details } : {}),
      });
    }

    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    if (typeof error === 'object' && error !== null && 'statusCode' in error) {
      const fastifyStatus = Number((error as { statusCode?: unknown }).statusCode);
      if (fastifyStatus >= 400 && fastifyStatus < 500) {
        return reply.status(fastifyStatus).send({
          error: error instanceof Error ? error.message : 'Bad request',
          code: 'BAD_REQUEST',
        });
      }
    }

    app.log.error({ err: error }, 'Unhandled request error');
    return reply.status(500).send({
      error: 'Internal server error',
      code: 'INTERNAL_ERROR',
    });
  });

  const wsHub = new WsHub({
    httpServer: app.server,
    db: dbConn.db,
    jwtSecret: env.JWT_SECRET,
    allowedOrigins,
  });

  const pubSub = await createMatchPubSubSubscriber(env.REDIS_URL, (matchId, payload) => {
    wsHub.broadcast(matchId, payload);
  });

  const outboxPublisher = new OutboxPublisher(dbConn.db, redis);
  if (options.enableOutboxSweeper !== false) {
    outboxPublisher.start();
  }

  let simulator: DemoSimulator | null = null;
  if (options.enableSimulator) {
    simulator = new DemoSimulator({
      db: dbConn.db,
      redis,
      intervalMs: env.DEMO_BALL_INTERVAL_MS,
      onBallCommitted: async (committed) => {
        await outboxPublisher.publishByIds(committed.outboxEventIds);
      },
      onError: (err) => {
        app.log.error({ err }, 'Demo simulator tick error');
      },
    });
  }

  const sessionService = new SessionService(dbConn.db, redis, env);
  const { authenticate, requireRole } = createAuthGuards(env.JWT_SECRET, {
    isTokenJtiActive: (jti) => sessionService.isTokenJtiActive(jti),
    onRoleDenied: (request, requiredRoles) => {
      void recordSecurityAudit(dbConn.db, {
        userId: request.authUser?.id ?? null,
        eventType: 'role_denied',
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
        metadata: { route: request.url, requiredRoles },
      });
    },
  });
  const requireAdmin = requireRole('admin');

  let activeAiProvider: AIProvider = options.aiProvider ?? createAIProvider(env);
  const recentMatchViewAt = new Map<string, number>();
  const markMatchViewed = (matchId: string): void => {
    recentMatchViewAt.set(matchId, Date.now());
  };
  const shouldProcessMatchAi = (matchId: string): boolean => {
    if (matchId !== 'demo' || activeAiProvider.name === 'mock') {
      return true;
    }
    if (wsHub.getConnectedCount(matchId) > 0) {
      return true;
    }
    const lastViewedAt = recentMatchViewAt.get(matchId);
    return lastViewedAt !== undefined && Date.now() - lastViewedAt < 180_000;
  };

  const quotaManager = new AIQuotaManager(redis, env, options.aiQuotaKeyPrefix);
  const commentaryBatchWindowMs =
    env.NODE_ENV === 'test' || activeAiProvider.name === 'mock'
      ? 250
      : Math.max(250, (env.AI_COMMENTARY_BATCH_SIZE - 1) * env.DEMO_BALL_INTERVAL_MS + 1000);
  const commentaryWorker = new BallCommentaryWorker(
    dbConn.db,
    redis,
    activeAiProvider,
    quotaManager,
    env.AI_COMMENTARY_BATCH_SIZE,
    commentaryBatchWindowMs,
    shouldProcessMatchAi,
  );
  const summaryWorker = new InningsSummaryWorker(
    dbConn.db,
    redis,
    activeAiProvider,
    quotaManager,
    shouldProcessMatchAi,
  );

  if (options.enableAiWorkers !== false) {
    attachOutboxAIHooks({
      outboxPublisher,
      commentaryWorker,
      summaryWorker,
    });
  }

  const moderationService = new ChatModerationService(async (text) => {
    const quota = await quotaManager.tryConsume('interactive');
    if (!quota.allowed) {
      return { status: 'unavailable_quota', blocked: false };
    }
    try {
      const result = await activeAiProvider.moderateChatMessage(text);
      return { status: 'ok', blocked: result.blocked, reason: result.reason };
    } catch (err) {
      if (err instanceof AIProviderError && err.kind === 'quota_exhausted') {
        return { status: 'unavailable_quota', blocked: false };
      }
      return { status: 'failed', blocked: false };
    }
  });

  const setAIProvider = (provider: AIProvider): void => {
    activeAiProvider = provider;
    commentaryWorker.setAIProvider(provider);
    summaryWorker.setAIProvider(provider);
  };

  const pushService = new WicketPushService(
    dbConn.db,
    {
      subject: env.VAPID_SUBJECT,
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
    },
    options.pushTransport,
  );

  outboxPublisher.setHooks({
    onWicketPush: (payload) => {
      void pushService.dispatchWicketNotification(payload).catch((err) => {
        app.log.error({ err }, 'Wicket push dispatch error');
      });
    },
  });

  await app.register(createHealthRoutes({ dbConn, redis }));
  await app.register(
    createAuthRoutes({
      db: dbConn.db,
      redis,
      env,
      sessionService,
      allowedOrigins,
      authenticate,
      rateLimitOverride: options.authRateLimitOverride,
    }),
  );
  await app.register(
    createGoogleOAuthRoutes({
      db: dbConn.db,
      env,
      sessionService,
      oauthClient: options.googleOAuthClient,
    }),
  );
  await app.register(
    createMatchRoutes({
      db: dbConn.db,
      outboxPublisher,
      authenticate,
      requireAdmin,
      onMatchViewed: markMatchViewed,
    }),
  );
  await app.register(
    createPredictionRoutes({
      db: dbConn.db,
      authenticate,
    }),
  );
  await app.register(
    createChatRoutes({
      db: dbConn.db,
      redis,
      moderationService,
      outboxPublisher,
      authenticate,
      rateLimitPrefix: options.chatRateLimitPrefix,
    }),
  );
  await app.register(
    createAiRoutes({
      db: dbConn.db,
      redis,
      getAiProvider: () => activeAiProvider,
      quotaManager,
      authenticate,
      askRateLimitPrefix: options.askRateLimitPrefix,
    }),
  );
  await app.register(
    createAdminRoutes({
      db: dbConn.db,
      env,
      wsHub,
      quotaManager,
      authenticate,
      requireAdmin,
    }),
  );
  await app.register(
    createPushRoutes({
      db: dbConn.db,
      pushService,
      authenticate,
    }),
  );
  await app.register(createPlayerRoutes({ db: dbConn.db }));

  if (env.SERVE_WEB_DIST === 'true') {
    const currentFile = fileURLToPath(import.meta.url);
    const webDistDir = path.resolve(path.dirname(currentFile), '../../web/dist');
    if (fs.existsSync(webDistDir)) {
      await app.register(fastifyStatic, {
        root: webDistDir,
        wildcard: false,
      });

      app.setNotFoundHandler((request, reply) => {
        if (request.url.startsWith('/api/') || request.url.startsWith('/ws')) {
          return reply.status(404).send({
            error: 'API route not found',
            code: 'NOT_FOUND',
          });
        }
        return reply.sendFile('index.html');
      });
    }
  }

  if (simulator) {
    simulator.start();
  }

  const close = async (): Promise<void> => {
    if (simulator) {
      await simulator.stop();
    }
    await app.close();
    await outboxPublisher.stop();
    await commentaryWorker.stop();
    await summaryWorker.stop();
    await wsHub.close();
    await pubSub.close();
    if (ownsRedis) {
      await redis.quit();
    }
    if (ownsDb) {
      await dbConn.close();
    }
  };

  return {
    app,
    env,
    dbConn,
    redis,
    wsHub,
    outboxPublisher,
    moderationService,
    quotaManager,
    commentaryWorker,
    summaryWorker,
    pushService,
    sessionService,
    simulator,
    setAIProvider,
    close,
  };
}
