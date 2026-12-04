import { SuggestRequestInput } from '@/contracts';
import { aiEnabled } from '@/lib/ai';
import { getDb } from '@/lib/db';
import { apiRoute, json, readJson } from '@/server/http';
import { clientKey, enforceRateLimit, takeRateLimit } from '@/server/rate-limit';
import { suggestForDraft } from '@/server/suggest';

export const dynamic = 'force-dynamic';

/**
 * ✨ Suggest from /new, before the decision exists. 20 requests a minute per client (429
 * past that). There's no decision to charge a model call to yet, so the AI calls have
 * their own cap, 10 per client per 10 minutes; past it (or with AI off) the answer is the
 * free category defaults, not an error.
 */
export const POST = apiRoute(async (request) => {
  const db = getDb();
  const client = clientKey(request.headers, request.cookies);
  await enforceRateLimit(db, 'suggest', client);
  const input = await readJson(request, SuggestRequestInput);
  const useAi = aiEnabled() && (await takeRateLimit(db, 'draftSuggestAi', client)).ok;
  return json(await suggestForDraft(input, useAi));
});
