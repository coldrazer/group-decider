import { getDbHandle, type DbHandle } from '@/lib/db';
import { EnvError, getEnv } from '@/lib/env';

import { appliedMigrations, readMigrations, type SqlConnection } from './db/migrate';
import { seedDatabase } from './db/seed';

const log = (message: string) => console.info(`[group-decider] ${message}`);

/**
 * Runs once when the Node server starts (see src/instrumentation.ts).
 *
 * A bad environment is fatal: we print what's wrong and exit, so a misconfigured
 * deploy fails loudly at boot rather than on someone's first vote. An unreachable
 * database is not fatal: pages that don't need it keep working, /api/health
 * reports it, and the connection is retried on the next request.
 */
export async function bootServer({
  exit = (code: number): void => process.exit(code),
  getHandle = getDbHandle,
}: { exit?: (code: number) => void; getHandle?: () => DbHandle } = {}) {
  let env;
  try {
    env = getEnv();
  } catch (error) {
    if (!(error instanceof EnvError)) throw error;
    console.error(`\n${error.message}\n`);
    exit(1);
    return;
  }

  try {
    const handle = getHandle();
    const applied = await handle.connect();
    log(`database ready: ${handle.target.label} (${env.NODE_ENV})`);
    if (applied.length) log(`applied migrations: ${applied.join(', ')}`);

    if (handle.target.kind === 'postgres') {
      await warnAboutPendingMigrations(handle);
    } else if (shouldSeedDemoData(env.NODE_ENV, applied, (await readMigrations()).length)) {
      // A zero-setup dev database (fresh clone, hosted preview) starts with demo data.
      await seedDatabase(handle.db);
      log('seeded the new dev database with demo data (see prisma/seed.ts)');
    }
  } catch (error) {
    if (getEnv().NODE_ENV === 'development') console.error(error);
    console.error(
      `[group-decider] database unavailable: ${(error as Error).message}\n` +
        '  Pages that need it will fail until it is reachable; check /api/health.\n' +
        '  Using docker locally? Start it with: npm run db:up',
    );
  }
}

/**
 * Seed only a development database this start created from nothing (it ran every
 * migration), so demo data never lands in production or on top of real data.
 */
export function shouldSeedDemoData(nodeEnv: string, applied: string[], totalMigrations: number) {
  return nodeEnv === 'development' && applied.length > 0 && applied.length === totalMigrations;
}

// Postgres servers are migrated by the Prisma CLI, not on boot; say so if it hasn't run.
async function warnAboutPendingMigrations({ db }: DbHandle) {
  const conn: SqlConnection = {
    exec: (sql) => db.$executeRawUnsafe(sql),
    query: async (sql, params = []) => ({
      rows: await db.$queryRawUnsafe<unknown[]>(sql, ...params),
    }),
  };
  const [applied, all] = await Promise.all([appliedMigrations(conn), readMigrations()]);
  const pending = all.filter((migration) => !applied.has(migration.name));
  if (pending.length) {
    console.warn(
      `[group-decider] ${pending.length} migration(s) not applied yet: ` +
        `${pending.map((migration) => migration.name).join(', ')}\n` +
        '  Run: npm run db:migrate',
    );
  }
}
