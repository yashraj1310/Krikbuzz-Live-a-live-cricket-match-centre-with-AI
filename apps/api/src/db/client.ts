import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadEnv } from '../config/env.js';
import * as schema from './schema.js';

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DbConnection {
  pool: Pool;
  db: AppDatabase;
  close: () => Promise<void>;
}

function resolvePoolSsl(
  connectionString: string,
): false | { rejectUnauthorized: boolean } | undefined {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === 'postgres';
    if (sslMode === 'require' || (!isLocalHost && process.env.NODE_ENV === 'production')) {
      return { rejectUnauthorized: false };
    }
  } catch {
    // Fallback to pg default parsing when URL is non-standard
  }
  return undefined;
}

export function createDbConnection(databaseUrl?: string): DbConnection {
  const url = databaseUrl ?? loadEnv().DATABASE_URL;
  const ssl = resolvePoolSsl(url);
  const pool = new Pool({
    connectionString: url,
    ...(ssl !== undefined ? { ssl } : {}),
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    close: async () => {
      await pool.end();
    },
  };
}
