import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MATCH_FORMATS } from '@krikbuzz/shared';
import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDbConnection } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';

export function getFoundationStatus(): {
  status: 'initialized';
  nodeEnv: string;
  aiProvider: string;
  demoOversPerInnings: number;
  supportedFormats: readonly string[];
} {
  const env = loadEnv();
  return {
    status: 'initialized',
    nodeEnv: env.NODE_ENV,
    aiProvider: env.AI_PROVIDER,
    demoOversPerInnings: env.DEMO_OVERS_PER_INNINGS,
    supportedFormats: MATCH_FORMATS,
  };
}

export async function startServer(): Promise<void> {
  const env = loadEnv();
  await runMigrations(env.DATABASE_URL);
  const seedConn = createDbConnection(env.DATABASE_URL);
  try {
    await seedDatabase(seedConn.db, env);
  } finally {
    await seedConn.close();
  }

  const built = await buildApp({
    env,
    enableSimulator: true,
    enableOutboxSweeper: true,
  });

  await built.app.listen({
    host: '0.0.0.0',
    port: built.env.PORT,
  });

  const shutdown = async () => {
    await built.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

const isDirectEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  startServer().catch((err: unknown) => {
    console.error('Failed to start server:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
