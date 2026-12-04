import { SubmitBallotInput } from '@/contracts';
import { getDb } from '@/lib/db';
import { slugParam, viewFor } from '@/server/api';
import { apiRoute, json, readJson } from '@/server/http';
import { cookieSecure, readToken, setTokenCookie, voterCookieName } from '@/server/identity';
import { clientKey, enforceRateLimit } from '@/server/rate-limit';
import { submitBallot } from '@/server/writes';

export const dynamic = 'force-dynamic';

/**
 * Submit or change the caller's ballot. The first one issues the voter cookie; later
 * ones replace every vote and the veto. 201 for a new voter, 200 for a change. 30 per
 * client per decision per minute, autosaved taps included (429 past that).
 */
export const POST = apiRoute(
  async (request, context: RouteContext<'/api/decisions/[slug]/ballot'>) => {
    const slug = await slugParam(context);
    await enforceRateLimit(
      getDb(),
      'ballot',
      `${slug}:${clientKey(request.headers, request.cookies)}`,
    );
    const input = await readJson(request, SubmitBallotInput);
    const cookie = voterCookieName(slug);
    const { voterToken, created } = await submitBallot(
      getDb(),
      slug,
      input,
      readToken(request, cookie),
    );

    const response = json(await viewFor(request, slug, { voter: voterToken }), created ? 201 : 200);
    setTokenCookie(response, cookie, voterToken, cookieSecure(request));
    return response;
  },
);
