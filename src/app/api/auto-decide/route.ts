import { getDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { sameSecret } from '@/lib/same-secret';
import { autoDecideOverdue } from '@/server/auto-decide';
import { errorResponse, apiRoute, json } from '@/server/http';
import { afterResponse, explainResult } from '@/server/verdict';

export const dynamic = 'force-dynamic';

/**
 * Decides every overdue decision (ARCHITECTURE.md §9): the endpoint the scheduled
 * workflow calls every 15 minutes. Needs `Authorization: Bearer $AUTO_DECIDE_SECRET`;
 * with no secret configured it doesn't exist (404). Idempotent, so a repeat or an
 * overlapping run decides nothing twice.
 */
export const POST = apiRoute(async (request) => {
  const secret = getEnv().AUTO_DECIDE_SECRET;
  if (!secret) return errorResponse('not_found', 'Not found.');

  // A wrong secret looks the same as a secret that was never set: the route does not exist.
  const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!sameSecret(given, secret)) return errorResponse('not_found', 'Not found.');

  const db = getDb();
  const verdicts: Promise<unknown>[] = [];
  const report = await autoDecideOverdue(db, {
    // The verdicts are written after the response, like after a host's Decide.
    onDecided: (decisionId) => {
      verdicts.push(explainResult(db, decisionId).catch((error) => console.error('[ai]', error)));
    },
  });
  afterResponse(() => Promise.allSettled(verdicts));
  return json(report);
});
