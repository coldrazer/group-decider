import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';
import { PrismaPg } from '@prisma/adapter-pg';
import type { SqlDriverAdapterFactory } from '@prisma/driver-adapter-utils';

import { PrismaClient } from '@/generated/prisma/client';
import { getEnv } from '@/lib/env';
import { resolveDatabaseTarget, type DatabaseTarget } from '@/server/db/config';
import { assertEmbeddedDbFree, EMBEDDED_LOCK_FILE, releaseEmbeddedDb } from '@/server/db/lock';
import { migrate } from '@/server/db/migrate';

/**
 * The app's one Prisma client.
 *
 * DATABASE_URL picks the driver (src/server/db/config.ts): postgres:// goes through
 * @prisma/adapter-pg, file: / memory: through embedded Postgres (PGlite). Both are
 * Postgres, so queries never branch on it.
 *
 * Nothing connects until the first query, so importing this during `next build` is
 * harmless. Embedded databases apply pending migrations on that first connection;
 * Postgres servers are migrated by the Prisma CLI (`npm run db:migrate`, `npm start`).
 */

export type DbHandle = {
  readonly db: PrismaClient;
  readonly target: DatabaseTarget;
  /** Connects, applying pending migrations to an embedded database. Returns the ones applied. */
  connect(): Promise<string[]>;
  close(): Promise<void>;
};

export function createDb(databaseUrl: string): DbHandle {
  const target = resolveDatabaseTarget(databaseUrl);
  return target.kind === 'postgres' ? createPostgresDb(target) : createEmbeddedDb(target);
}

function createPostgresDb(target: Extract<DatabaseTarget, { kind: 'postgres' }>): DbHandle {
  const adapter = new PrismaPg(
    {
      connectionString: target.url,
      max: 10,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
    },
    // An idle client losing its connection must not crash the server; the pool replaces it.
    { onPoolError: (error) => console.error('[db] idle Postgres client error:', error.message) },
  );
  const db = new PrismaClient({ adapter });
  return {
    db,
    target,
    async connect() {
      await db.$queryRaw`SELECT 1`;
      return [];
    },
    close: () => db.$disconnect(),
  };
}

function createEmbeddedDb(target: Extract<DatabaseTarget, { kind: 'embedded' }>): DbHandle {
  let opening: Promise<{ pglite: PGlite; applied: string[] }> | undefined;

  const open = () =>
    (opening ??= (async () => {
      const { PGlite } = await import('@electric-sql/pglite');
      if (target.dataDir) {
        assertEmbeddedDbFree(target.dataDir);
        await mkdir(target.dataDir, { recursive: true });
      }
      const pglite = await PGlite.create(target.dataDir ?? undefined);
      try {
        if (target.dataDir) {
          await writeFile(path.join(target.dataDir, EMBEDDED_LOCK_FILE), String(process.pid));
        }
        return { pglite, applied: await migrate(pglite) };
      } catch (error) {
        await pglite.close().catch(() => {}); // never leave a second instance on the same files
        throw error;
      }
    })().catch((error: unknown) => {
      opening = undefined; // let the next query retry
      throw error;
    }));

  // Prisma calls connect() on the first query; until then nothing touches the disk.
  const adapter: SqlDriverAdapterFactory = {
    provider: 'postgres',
    adapterName: 'pglite-prisma-adapter',
    async connect() {
      const [{ pglite }, { PrismaPGlite }] = await Promise.all([
        open(),
        import('pglite-prisma-adapter'),
      ]);
      return new PrismaPGlite(pglite).connect();
    },
  };
  const db = new PrismaClient({ adapter });

  return {
    db,
    target,
    async connect() {
      const { applied } = await open();
      await db.$queryRaw`SELECT 1`;
      return applied;
    },
    async close() {
      await db.$disconnect();
      if (!opening) return;
      const { pglite } = await opening.catch(() => ({ pglite: undefined }));
      opening = undefined;
      await pglite?.close();
      if (target.dataDir) releaseEmbeddedDb(target.dataDir);
    },
  };
}

// Kept on globalThis: Next compiles instrumentation and each route into separate module
// graphs, and an embedded database must only ever be opened once per process.
const globalForDb = globalThis as typeof globalThis & {
  __groupDeciderDb?: { url: string; handle: DbHandle };
};

/** The process-wide handle for DATABASE_URL. Throws EnvError if the environment is invalid. */
export function getDbHandle(): DbHandle {
  const url = getEnv().DATABASE_URL;
  const cached = globalForDb.__groupDeciderDb;
  if (cached?.url === url) return cached.handle;

  const handle = createDb(url);
  globalForDb.__groupDeciderDb = { url, handle };
  return handle;
}

/**
 * Makes `handle` the process-wide one while DATABASE_URL is `url`: integration tests
 * drive the real route handlers against the test database this way.
 */
export function setDbHandle(url: string, handle: DbHandle): void {
  globalForDb.__groupDeciderDb = { url, handle };
}

/** The process-wide Prisma client. */
export function getDb(): PrismaClient {
  return getDbHandle().db;
}

/** Closes and forgets the process-wide handle (tests and scripts). */
export async function closeDb(): Promise<void> {
  const cached = globalForDb.__groupDeciderDb;
  globalForDb.__groupDeciderDb = undefined;
  await cached?.handle.close();
}
