import { getDb } from '@/lib/db';
import { getDashboard, hostClaims } from '@/server/dashboard';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/**
 * The caller's dashboard: decisions hosted from this browser (its `gd_host_*` cookies,
 * each checked against its own decision) plus `?host=<token>`. No key needed: it only
 * ever shows the caller's own decisions. Polled every 5 s by /dashboard.
 */
export const GET = apiRoute(async (request) => {
  const claims = hostClaims(request.cookies.getAll(), request.nextUrl.searchParams.get('host'));
  return json(await getDashboard(getDb(), claims));
});
