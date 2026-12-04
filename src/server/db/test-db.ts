import pg from 'pg';

import { createDb, type DbHandle } from '@/lib/db';

import { resolveDatabaseTarget } from './config';
import { migrate } from './migrate';

/**
 * A clean, migrated database for integration tests.
 *
 * With TEST_DATABASE_URL set (see .env.test.example) this is the docker Postgres
 * 16 test database, wiped first. Otherwise it's a fresh in-memory embedded
 * Postgres, so `npm test` works on a fresh clone with nothing running.
 */
export async function openTestDb(): Promise<DbHandle> {
  const url = process.env.TEST_DATABASE_URL?.trim() || 'memory:';
  const target = resolveDatabaseTarget(url);

  if (target.kind === 'postgres') {
    if (!/_test$/.test(target.label)) {
      throw new Error(
        `Refusing to wipe ${target.label}: TEST_DATABASE_URL must name a database ending in _test.`,
      );
    }
    await resetPostgres(target.url);
  }

  const handle = createDb(url);
  await handle.connect(); // embedded: creates and migrates the in-memory database
  return handle;
}

async function resetPostgres(url: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    await migrate({
      exec: (sql) => client.query(sql),
      query: (sql, params) => client.query(sql, params),
    });
  } finally {
    await client.end();
  }
}
