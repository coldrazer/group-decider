/**
 * npm run stats [-- --url https://decide.example.com --key <STATS_KEY>]
 *
 * Prints Group Decider's 7-day stats: the same numbers, in the same words, as the
 * /dashboard/stats page, from the same module (src/lib/stats.ts).
 *
 * With no arguments it opens DATABASE_URL itself, so that must be a Postgres server or an
 * embedded database no running server holds. With --url it asks a running app instead
 * (GET /api/stats, with --key or STATS_KEY), which is how to read a deployment or a dev
 * server that owns its embedded database.
 */
import nextEnv from '@next/env';

import { StatsResponse } from '@/contracts';
import { createDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { computeStats, formatStatsReport, statsResponse } from '@/lib/stats';
import { resolveDatabaseTarget } from '@/server/db/config';
import { assertEmbeddedDbFree } from '@/server/db/lock';

import { DemoError, parseArgs } from './lib/demo-client';

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

async function fromApp(url: string, key: string | undefined): Promise<StatsResponse> {
  if (!key) throw new DemoError('Pass --key, or set STATS_KEY, to read stats from a running app.');
  let response: Response;
  try {
    response = await fetch(`${url.replace(/\/+$/, '')}/api/stats`, {
      headers: { 'x-stats-key': key },
    });
  } catch {
    throw new DemoError(`Couldn't reach ${url}.`);
  }
  if (response.status === 404) throw new DemoError(`${url} has no STATS_KEY set, so no stats.`);
  if (response.status === 403) throw new DemoError('That stats key is wrong.');
  if (!response.ok) throw new DemoError(`${url} answered ${response.status}.`);
  return StatsResponse.parse(await response.json());
}

async function fromDatabase(): Promise<StatsResponse> {
  const { DATABASE_URL } = getEnv();
  const target = resolveDatabaseTarget(DATABASE_URL);
  if (target.kind === 'embedded') {
    if (!target.dataDir) throw new DemoError('DATABASE_URL=memory: is empty in a new process.');
    assertEmbeddedDbFree(target.dataDir);
  }
  const handle = createDb(DATABASE_URL);
  try {
    await handle.connect();
    return statsResponse(await computeStats(handle.db));
  } finally {
    await handle.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { url: 'value', key: 'value' });
  const response = args.url
    ? await fromApp(args.url, args.key ?? process.env.STATS_KEY)
    : await fromDatabase();
  console.log(formatStatsReport(response));
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof DemoError ? error.message : error}`);
  process.exit(1);
});
