import { AddOptionInput } from '@/contracts';
import { getDb } from '@/lib/db';
import { slugParam, viewFor } from '@/server/api';
import { apiRoute, json, readJson } from '@/server/http';
import { hostCookieName, readToken, voterCookieName } from '@/server/identity';
import { addOption } from '@/server/writes';

export const dynamic = 'force-dynamic';

/** Add an option: the host, or anyone who has voted. At most 12, no duplicate names. */
export const POST = apiRoute(
  async (request, context: RouteContext<'/api/decisions/[slug]/options'>) => {
    const slug = await slugParam(context);
    const input = await readJson(request, AddOptionInput);
    await addOption(getDb(), slug, input, {
      hostToken: readToken(request, hostCookieName(slug)),
      voterToken: readToken(request, voterCookieName(slug)),
    });
    return json(await viewFor(request, slug), 201);
  },
);
