import type { PrismaClient } from '@/generated/prisma/client';

import { autoDecideDecision, findOverdueSlugs, type AutoDecideOutcome } from './writes';

/**
 * Decides every open decision whose deadline has passed, through the same code as the
 * Decide button (`autoDecideDecision` → `freezeResult`). Run on a schedule by the
 * `scripts/auto-decide.ts` CLI or `POST /api/auto-decide` (ARCHITECTURE.md §9).
 *
 * Idempotent: a second run finds nothing open and overdue, and a decision that was
 * decided between the lookup and its turn is reported as already decided, untouched.
 * One decision failing doesn't stop the others.
 */

export type AutoDecideReport = {
  checked: number;
  decided: string[];
  /** Overdue but left open: nobody has voted yet. */
  waiting: string[];
  /** Decided by someone else (the host) between the lookup and its turn. */
  alreadyDecided: string[];
  failed: { slug: string; error: string }[];
};

export async function autoDecideOverdue(
  db: PrismaClient,
  {
    now = new Date(),
    onDecided,
  }: {
    now?: Date;
    /** Called once per decision this run decided, e.g. to write the AI verdict. */
    onDecided?: (decisionId: string, slug: string) => Promise<unknown> | void;
  } = {},
): Promise<AutoDecideReport> {
  const slugs = await findOverdueSlugs(db, { now });
  const report: AutoDecideReport = {
    checked: slugs.length,
    decided: [],
    waiting: [],
    alreadyDecided: [],
    failed: [],
  };
  const bucket: Record<Exclude<AutoDecideOutcome, 'not_overdue'>, string[]> = {
    decided: report.decided,
    no_ballots: report.waiting,
    already_decided: report.alreadyDecided,
  };

  for (const slug of slugs) {
    try {
      const { outcome, decisionId } = await autoDecideDecision(db, slug, { now });
      if (outcome === 'not_overdue') continue; // can't happen for a row we just selected
      bucket[outcome].push(slug);
      if (outcome === 'decided') await onDecided?.(decisionId, slug);
    } catch (error) {
      report.failed.push({ slug, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return report;
}
