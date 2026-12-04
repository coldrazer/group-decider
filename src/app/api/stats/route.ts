import { getDb } from '@/lib/db';
import { computeStats, statsResponse } from '@/lib/stats';
import { apiRoute, errorResponse, json } from '@/server/http';
import { checkStatsKey } from '@/server/stats-key';

export const dynamic = 'force-dynamic';

/**
 * The global 7-day stats (src/lib/stats.ts) as numbers plus display tiles. Needs the
 * STATS_KEY, in an `x-stats-key` header or `?key=`; 404 when no key is configured,
 * 403 when it's missing or wrong. The stats page refreshes from here.
 */
export const GET = apiRoute(async (request) => {
  const given = request.headers.get('x-stats-key') ?? request.nextUrl.searchParams.get('key');
  const gate = checkStatsKey(given);
  if (gate === 'disabled') return errorResponse('not_found', 'Not found.');
  if (gate === 'denied') return errorResponse('forbidden', 'The stats key is missing or wrong.');
  return json(statsResponse(await computeStats(getDb())));
});
