import { DecideInput } from '@/contracts';
import { getDb } from '@/lib/db';
import { slugParam } from '@/server/api';
import { apiRoute, json, readJson } from '@/server/http';
import { hostCookieName, readToken, voterCookieName } from '@/server/identity';
import { clientKey, enforceRateLimit } from '@/server/rate-limit';
import { suggestForDecision } from '@/server/suggest';

export const dynamic = 'force-dynamic';

/**
 * ✨ Suggest for a saved decision: the host or anyone who has voted. Takes no body. At most
 * 5 AI calls per decision; after that, or with AI off or failing, the category defaults.
 * 20 requests a minute per client (429 past that).
 * Every suggestion respects the limits voters have set.
 */
export const POST = apiRoute(
  async (request, context: RouteContext<'/api/decisions/[slug]/suggest'>) => {
    const slug = await slugParam(context);
    await enforceRateLimit(getDb(), 'suggest', clientKey(request.headers, request.cookies));
    await readJson(request, DecideInput, { allowEmpty: true });
    return json(
      await suggestForDecision(getDb(), slug, {
        hostToken: readToken(request, hostCookieName(slug)),
        voterToken: readToken(request, voterCookieName(slug)),
      }),
    );
  },
);
