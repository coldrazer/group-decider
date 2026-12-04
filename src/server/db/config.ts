import path from 'node:path';

/**
 * Where the database lives, decided by DATABASE_URL alone:
 *
 *   postgres://… / postgresql://…   a real Postgres server (docker compose locally, managed in prod)
 *   file:./data/pglite  or a bare path   embedded Postgres (PGlite) persisted to that directory
 *   memory:                          embedded Postgres held in memory (tests, throwaway previews)
 *
 * Both kinds speak the same Postgres SQL, so the rest of the app never branches on this.
 */
export type DatabaseTarget =
  | { kind: 'postgres'; url: string; label: string }
  | { kind: 'embedded'; dataDir: string | null; label: string };

const POSTGRES_SCHEME = /^postgres(ql)?:\/\//i;
const MEMORY = /^memory:(\/\/)?$/i;
const FILE_SCHEME = /^file:(\/\/)?/i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

export function resolveDatabaseTarget(raw: string, cwd = process.cwd()): DatabaseTarget {
  const value = raw.trim();
  if (!value) throw new Error('is empty');

  if (POSTGRES_SCHEME.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error('is not a valid Postgres URL');
    }
    const database = url.pathname.replace(/^\//, '');
    if (!url.hostname) throw new Error('is missing a host (postgres://user:pass@HOST:5432/db)');
    if (!database) throw new Error('is missing a database name (postgres://…:5432/DBNAME)');
    // Never echo credentials into logs or the health endpoint.
    const label = `postgres://${url.hostname}:${url.port || '5432'}/${database}`;
    return { kind: 'postgres', url: value, label };
  }

  if (MEMORY.test(value)) return { kind: 'embedded', dataDir: null, label: 'embedded (in-memory)' };

  if (ANY_SCHEME.test(value) && !FILE_SCHEME.test(value)) {
    const scheme = value.slice(0, value.indexOf(':'));
    throw new Error(
      `uses an unsupported scheme "${scheme}:" (expected postgres://, file: or memory:)`,
    );
  }

  const dataDir = path.resolve(cwd, value.replace(FILE_SCHEME, ''));
  return { kind: 'embedded', dataDir, label: `embedded (${path.relative(cwd, dataDir) || '.'})` };
}
