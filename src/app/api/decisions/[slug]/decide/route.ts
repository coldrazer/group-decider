import { DecideInput } from '@/contracts';
import { getDb } from '@/lib/db';
import { slugParam, viewFor } from '@/server/api';
import { apiRoute, json, readJson } from '@/server/http';
import { hostCookieName, readToken } from '@/server/identity';
import { scheduleVerdict } from '@/server/verdict';
import { decideDecision } from '@/server/writes';

export const dynamic = 'force-dynamic';

/**
 * Host only: run the fairness engine and freeze the result. Idempotent: once decided,
 * every call returns the same result. The AI verdict, if any, follows after the response.
 */
export const POST = apiRoute(
  async (request, context: RouteContext<'/api/decisions/[slug]/decide'>) => {
    const slug = await slugParam(context);
    await readJson(request, DecideInput, { allowEmpty: true });
    const db = getDb();
    const { decidedNow, decisionId } = await decideDecision(
      db,
      slug,
      readToken(request, hostCookieName(slug)),
    );
    // The result is already committed with the template explanation. A model may write a
    // better one after the response is sent; the result page picks it up when it lands.
    if (decidedNow) scheduleVerdict(db, decisionId);
    return json(await viewFor(request, slug));
  },
);
