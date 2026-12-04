import { after } from 'next/server';

import { LIMITS } from '@/contracts';
import type { PrismaClient } from '@/generated/prisma/client';
import { AI_WORST_CASE_MS, aiEnabled, writeVerdict, type VerdictContext } from '@/lib/ai';

import { getResultView } from './decisions';

/**
 * The AI half of Decide. The engine has already picked the winner and the result is
 * committed with the template explanation; this only asks a model to say it better, and
 * swaps the text in if the answer passes every check (src/lib/ai: it names the engine's
 * winner, ends "Decision: {winner}.", stays short and on tone). The winner, ranking and
 * ledger are never touched.
 *
 * Nothing here is allowed to throw into the caller: Decide has already succeeded.
 */

export type VerdictOutcome =
  | 'agent' // the model's text is now the explanation
  | 'template' // asked, but the answer failed or didn't pass; the template stays
  | 'skipped'; // AI off, quota spent, or nothing to explain

/** Takes the decision's one verdict call, atomically. False once it's spent. */
export async function claimVerdictCall(db: PrismaClient, decisionId: string): Promise<boolean> {
  const rows = await db.$queryRaw<unknown[]>`
    UPDATE decision SET ai_verdict_calls = ai_verdict_calls + 1
    WHERE id = ${decisionId}::uuid AND ai_verdict_calls < ${LIMITS.aiVerdictCalls}
    RETURNING 1`;
  return rows.length > 0;
}

/** Asks for the verdict and, if it passes, UPDATEs the result's explanation. */
export async function explainResult(
  db: PrismaClient,
  decisionId: string,
  {
    write = writeVerdict,
    enabled = aiEnabled,
  }: { write?: typeof writeVerdict; enabled?: () => boolean } = {},
): Promise<VerdictOutcome> {
  if (!enabled()) return 'skipped';
  const decision = await db.decision.findUnique({
    where: { id: decisionId },
    select: { slug: true },
  });
  if (!decision || !(await claimVerdictCall(db, decisionId))) return 'skipped';

  const view = await getResultView(db, decision.slug);
  if (!view) return 'skipped';
  const text = await write(verdictContext(view));
  if (text === null) return 'template';

  // Only over the template: a result that already has the agent's text keeps it.
  const { count } = await db.result.updateMany({
    where: { decisionId, explanationSource: 'template' },
    data: { explanation: text, explanationSource: 'agent' },
  });
  return count > 0 ? 'agent' : 'skipped';
}

/** The engine's result, by name, in the shape the writer takes (never raw ballots). */
export function verdictContext(
  view: NonNullable<Awaited<ReturnType<typeof getResultView>>>,
): VerdictContext {
  return {
    winner: view.winner.name,
    runnerUp: view.runnerUp?.name ?? null,
    nobodyHatesIt: view.nobodyHatesIt,
    voterCount: view.voterCount,
    ranking: view.ranking.map(({ option, min, mean, ups, downs }) => ({
      name: option.name,
      min,
      mean,
      ups,
      downs,
    })),
    eliminated: view.eliminated.map(({ option, reasons }) => ({
      name: option.name,
      reasons: reasons.map((reason) => reason.text),
    })),
    relaxations: view.relaxations.map((relaxation) => relaxation.detail),
    compromises: view.compromises.map(({ voterName, bestOption, gap }) => ({
      name: voterName,
      bestOption: bestOption.name,
      gap,
    })),
  };
}

/**
 * How long after Decide the AI text can still land: the adapter's worst case (every
 * attempt timing out) plus a margin for the provider lookup and the database write.
 */
export const VERDICT_WINDOW_MS = AI_WORST_CASE_MS + 4_000;

/**
 * How long the result page should keep asking for the AI text, in ms (0: don't). Counted
 * from Decide, not from the page load, so a reload part-way through waits only for what's
 * left, and on the server's clock, so a phone whose clock is off doesn't stop early.
 * (A caller checks `aiEnabled()` too; this only looks at the result.)
 */
export function agentTextWaitMs(
  source: 'agent' | 'template',
  decidedAt: string,
  now: number = Date.now(),
): number {
  if (source !== 'template') return 0;
  return Math.max(0, Date.parse(decidedAt) + VERDICT_WINDOW_MS - now);
}

// Verdicts still being written, so tests (and a graceful shutdown) can wait for them.
const inFlight = new Set<Promise<unknown>>();

/** Resolves when every verdict started by scheduleVerdict has finished. */
export async function verdictsSettled(): Promise<void> {
  while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
}

/**
 * Starts the verdict after the response has gone out, so Decide returns at once and the
 * result page picks the text up when it lands. `after` keeps the work alive past the
 * response; outside a request (scripts, tests) it simply runs.
 */
export function scheduleVerdict(db: PrismaClient, decisionId: string): void {
  afterResponse(() => {
    const task = explainResult(db, decisionId).catch((error: unknown) => {
      console.error('[ai] verdict failed; the template explanation stays:', error);
    });
    inFlight.add(task);
    void task.finally(() => inFlight.delete(task));
    return task;
  });
}

/** Runs `task` once the response has been sent; outside a request it just starts it. */
export function afterResponse(task: () => Promise<unknown>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}
