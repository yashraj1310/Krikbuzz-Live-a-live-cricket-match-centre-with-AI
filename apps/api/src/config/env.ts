import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, '../../../../.env');
dotenv.config({ path: rootEnvPath, quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  RENDER_EXTERNAL_URL: z.string().optional().default(''),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().min(1).default('24h'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  COOKIE_SECRET: z.string().optional().default(''),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z
    .string()
    .optional()
    .default('http://localhost:5173/api/auth/google/callback'),
  SERVE_WEB_DIST: z.string().optional().default('false'),

  ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
  ADMIN_PASSWORD: z.string().min(12, 'ADMIN_PASSWORD must be at least 12 characters'),
  ADMIN_NAME: z.string().min(2).default('Krikbuzz Admin'),

  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),

  DEMO_OVERS_PER_INNINGS: z.coerce.number().int().min(1).max(50).default(5),
  DEMO_BALL_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),

  AI_PROVIDER: z.enum(['mock', 'gemini', 'groq']).default('mock'),
  AI_DAILY_COMMENTARY_CALL_LIMIT: z.coerce.number().int().min(0).default(200),
  AI_DAILY_INTERACTIVE_RESERVE: z.coerce.number().int().min(0).default(300),
  AI_COMMENTARY_BATCH_SIZE: z.coerce.number().int().min(1).max(10).default(3),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().optional().default(''),
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_MODEL: z.string().optional().default(''),

  VAPID_SUBJECT: z.string().optional().default('mailto:admin@krikbuzz.local'),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const externalUrl = (source.RENDER_EXTERNAL_URL ?? '').trim().replace(/\/+$/, '');
  const normalizedAiProvider = (source.AI_PROVIDER ?? '').trim().toLowerCase();
  const normalizedSource: NodeJS.ProcessEnv = {
    ...source,
    AI_PROVIDER: normalizedAiProvider.length > 0 ? normalizedAiProvider : undefined,
    CORS_ORIGIN:
      source.CORS_ORIGIN && source.CORS_ORIGIN.trim().length > 0
        ? source.CORS_ORIGIN
        : externalUrl || 'http://localhost:5173',
    GOOGLE_REDIRECT_URI:
      source.GOOGLE_REDIRECT_URI && source.GOOGLE_REDIRECT_URI.trim().length > 0
        ? source.GOOGLE_REDIRECT_URI
        : externalUrl
          ? `${externalUrl}/api/auth/google/callback`
          : 'http://localhost:5173/api/auth/google/callback',
  };

  const parsed = envSchema.safeParse(normalizedSource);
  if (!parsed.success) {
    const issuePaths = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n- ${issuePaths.join('\n- ')}`);
  }
  return parsed.data;
}
