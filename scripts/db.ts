/**
 * npm run db:migrate | db:reset | db:seed
 *
 * The same commands work for both kinds of DATABASE_URL:
 *
 *   postgres://…  Prisma CLI: `prisma migrate dev`, `prisma migrate reset` + `prisma db seed`
 *   file: / memory:  embedded Postgres, which the Prisma CLI can't reach: the app's
 *                    migration runner replays prisma/migrations (src/server/db/migrate.ts)
 *
 * Extra arguments go to Prisma, e.g. `npm run db:migrate -- --name add_reactions`.
 */
import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// @next/env is CommonJS without static named exports, so Node's ESM loader needs the default.
import nextEnv from '@next/env';

import { createDb } from '@/lib/db';
import { EnvError, getEnv } from '@/lib/env';
import { resolveDatabaseTarget, type DatabaseTarget } from '@/server/db/config';
import { assertEmbeddedDbFree } from '@/server/db/lock';

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

const [command, ...extra] = process.argv.slice(2);

function run(args: string[]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const require = createRequire(import.meta.url);
const prismaCli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js');
const prisma = (...args: string[]) => run([prismaCli, ...args, ...extra]);
const seed = () => run([require.resolve('tsx/cli'), 'prisma/seed.ts']);

async function migrateEmbedded() {
  const handle = createDb(getEnv().DATABASE_URL);
  try {
    const applied = await handle.connect();
    console.info(
      applied.length
        ? `Applied to ${handle.target.label}: ${applied.join(', ')}`
        : `${handle.target.label} is up to date.`,
    );
  } finally {
    await handle.close();
  }
}

async function main(target: DatabaseTarget) {
  if (target.kind === 'embedded') {
    if (!target.dataDir && command !== 'migrate') {
      throw new Error(
        'DATABASE_URL=memory: lasts only as long as one process; nothing to reset or seed.',
      );
    }
    if (target.dataDir) assertEmbeddedDbFree(target.dataDir);
  }

  switch (command) {
    case 'migrate':
      if (target.kind === 'postgres') return prisma('migrate', 'dev');
      if (extra.length) {
        console.info(
          'Creating a migration needs a Postgres server: npm run db:up, then set DATABASE_URL.',
        );
      }
      return migrateEmbedded();

    case 'reset':
      if (target.kind === 'postgres') {
        prisma('migrate', 'reset', '--force');
        return seed();
      }
      if (target.dataDir) {
        await rm(target.dataDir, { recursive: true, force: true });
        console.info(`Deleted ${path.relative(process.cwd(), target.dataDir)}`);
      }
      await migrateEmbedded();
      return seed();

    case 'seed':
      return seed();

    default:
      console.error('Usage: tsx scripts/db.ts <migrate|reset|seed>');
      process.exit(1);
  }
}

try {
  await main(resolveDatabaseTarget(getEnv().DATABASE_URL));
} catch (error) {
  console.error(
    error instanceof EnvError ? `\n${error.message}\n` : `\n${(error as Error).message}\n`,
  );
  process.exit(1);
}
