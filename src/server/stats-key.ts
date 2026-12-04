import { getEnv } from '@/lib/env';
import { sameSecret } from '@/lib/same-secret';

/**
 * The gate on the global stats (/dashboard/stats and GET /api/stats). With no STATS_KEY
 * configured the stats don't exist; otherwise the caller must present the key. Compared
 * in constant time.
 */
export function checkStatsKey(given: string | null | undefined): 'disabled' | 'denied' | 'ok' {
  const key = getEnv().STATS_KEY;
  if (!key) return 'disabled';
  return sameSecret(given ?? '', key) ? 'ok' : 'denied';
}
