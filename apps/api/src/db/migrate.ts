import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDbConnection } from './client.js';

export async function runMigrations(databaseUrl?: string): Promise<void> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const localMigrations = path.resolve(currentDir, './migrations');
  const sourceMigrations = path.resolve(currentDir, '../../src/db/migrations');
  const migrationsFolder = fs.existsSync(localMigrations) ? localMigrations : sourceMigrations;
  const conn = createDbConnection(databaseUrl);
  try {
    await migrate(conn.db, { migrationsFolder });
  } finally {
    await conn.close();
  }
}

const isDirectEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  runMigrations()
    .then(() => {
      console.log('Database migrations applied successfully.');
    })
    .catch((err: unknown) => {
      console.error('Migration failed:', err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
