import { slugParam, viewFor } from '@/server/api';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/**
 * The public DecisionView: options, voters with their submitted flag, status, and the
 * result once decided. Votes stay hidden until then.
 */
export const GET = apiRoute(async (request, context: RouteContext<'/api/decisions/[slug]'>) => {
  const slug = await slugParam(context);
  return json(await viewFor(request, slug));
});
