import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Applies prisma/migrations to a database the Prisma CLI can't reach: embedded
 * Postgres (PGlite) and the test databases.
 *
 * Prisma Migrate stays the source of truth: it writes the migration files, and it
 * applies them to every postgres:// database (`npm run db:migrate`, `npm start`).
 * This runner replays the same files and records them in a `_prisma_migrations`
 * table of the same shape and checksum, so both paths agree on what has run.
 */

export type Migration = { name: string; sql: string; checksum: string };

/** Anything that can run SQL on one connection: a PGlite instance or a pg.Client. */
export interface SqlConnection {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Every migration in prisma/migrations, oldest first. Read from the project root at runtime. */
export async function readMigrations(): Promise<Migration[]> {
  // Paths spelled out from process.cwd() so the bundler can see they stay inside
  // prisma/migrations instead of tracing the whole project.
  const entries = await readdir(path.join(process.cwd(), 'prisma', 'migrations'), {
    withFileTypes: true,
  });
  const names = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(
        path.join(process.cwd(), 'prisma', 'migrations', name, 'migration.sql'),
        'utf8',
      );
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }),
  );
}

// Identical to the table Prisma Migrate creates.
const CREATE_MIGRATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                  VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum"            VARCHAR(64) NOT NULL,
    "finished_at"         TIMESTAMPTZ,
    "migration_name"      VARCHAR(255) NOT NULL,
    "logs"                TEXT,
    "rolled_back_at"      TIMESTAMPTZ,
    "started_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count" INTEGER NOT NULL DEFAULT 0
  );`;

/** Names of migrations recorded as applied, or [] if the table doesn't exist yet. */
export async function appliedMigrations(conn: SqlConnection): Promise<Map<string, string>> {
  const { rows: tables } = await conn.query(
    `SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS "exists"`,
  );
  if (!(tables as { exists: boolean }[])[0]?.exists) return new Map();
  const { rows } = await conn.query(
    `SELECT migration_name, checksum FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  return new Map(
    (rows as { migration_name: string; checksum: string }[]).map((row) => [
      row.migration_name,
      row.checksum,
    ]),
  );
}

/**
 * Applies every pending migration, each in its own transaction, and returns the names
 * applied. Refuses to continue if an applied migration's file has since been edited.
 */
export async function migrate(conn: SqlConnection, migrations?: Migration[]): Promise<string[]> {
  const all = migrations ?? (await readMigrations());
  await conn.exec(CREATE_MIGRATIONS_TABLE);
  const applied = await appliedMigrations(conn);

  const ran: string[] = [];
  for (const migration of all) {
    const checksum = applied.get(migration.name);
    if (checksum !== undefined) {
      if (checksum !== migration.checksum) {
        throw new Error(
          `Migration ${migration.name} was edited after it was applied. ` +
            'Never edit a shipped migration; add a new one (npm run db:migrate).',
        );
      }
      continue;
    }

    await conn.exec('BEGIN');
    try {
      await conn.exec(migration.sql);
      await conn.query(
        `INSERT INTO "_prisma_migrations"
           (id, checksum, migration_name, started_at, finished_at, applied_steps_count)
         VALUES ($1, $2, $3, now(), now(), 1)`,
        [randomUUID(), migration.checksum, migration.name],
      );
      await conn.exec('COMMIT');
    } catch (error) {
      await conn.exec('ROLLBACK').catch(() => {});
      throw new Error(`Migration ${migration.name} failed: ${(error as Error).message}`, {
        cause: error,
      });
    }
    ran.push(migration.name);
  }
  return ran;
}
