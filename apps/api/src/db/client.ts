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

export function createDbConnection(databaseUrl?: string): DbConnection {
  const url = databaseUrl ?? loadEnv().DATABASE_URL;
  const pool = new Pool({
    connectionString: url,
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
