/**
 * npm run auto-decide [-- --dry-run]
 *
 * Decides every open decision whose deadline has passed, through the same code as the
 * Decide button (src/server/auto-decide.ts), then asks for the AI verdict like a
 * host's Decide does. Safe to repeat and to overlap: a decision is decided once.
 * Meant for a scheduler (every 15 minutes, ARCHITECTURE.md §9). A decision nobody has
 * voted on stays open. Exits 1 if any decision failed.
 *
 * It opens the database itself, so DATABASE_URL must be a Postgres server, or an
 * embedded database no running server holds. Against a deployed app, call
 * `POST /api/auto-decide` instead (it does the same, behind AUTO_DECIDE_SECRET).
 */
import nextEnv from '@next/env';

import { createDb } from '@/lib/db';
import { EnvError, getEnv } from '@/lib/env';
import { resolveDatabaseTarget } from '@/server/db/config';
import { assertEmbeddedDbFree } from '@/server/db/lock';
import { autoDecideOverdue } from '@/server/auto-decide';
import { explainResult } from '@/server/verdict';
import { findOverdueSlugs } from '@/server/writes';

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

const dryRun = process.argv.slice(2).includes('--dry-run');

async function main(): Promise<number> {
  const { DATABASE_URL } = getEnv();
  const target = resolveDatabaseTarget(DATABASE_URL);
  if (target.kind === 'embedded') {
    if (!target.dataDir)
      throw new Error('DATABASE_URL=memory: lasts one process; nothing to decide.');
    assertEmbeddedDbFree(target.dataDir);
  }

  const handle = createDb(DATABASE_URL);
  try {
    await handle.connect();
    if (dryRun) {
      const slugs = await findOverdueSlugs(handle.db);
      console.info(
        `${slugs.length} overdue decision(s)${slugs.length ? `: ${slugs.join(', ')}` : ''}.`,
      );
      return 0;
    }

    const report = await autoDecideOverdue(handle.db, {
      // Awaited here (a script has no response to outlive), so the process doesn't exit mid-call.
      onDecided: (decisionId) => explainResult(handle.db, decisionId),
    });
    const list = (slugs: string[]) => (slugs.length ? `: ${slugs.join(', ')}` : '');
    console.info(`Checked ${report.checked} overdue decision(s).`);
    console.info(`  decided ${report.decided.length}${list(report.decided)}`);
    console.info(`  waiting for a first vote ${report.waiting.length}${list(report.waiting)}`);
    console.info(`  already decided ${report.alreadyDecided.length}${list(report.alreadyDecided)}`);
    for (const { slug, error } of report.failed) console.error(`  FAILED ${slug}: ${error}`);
    return report.failed.length > 0 ? 1 : 0;
  } finally {
    await handle.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      error instanceof EnvError ? error.message : `auto-decide failed: ${(error as Error).message}`,
    );
    process.exit(1);
  },
);
