import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PageShell } from '@/components/page-shell';
import { getDb } from '@/lib/db';
import { computeStats, statsResponse } from '@/lib/stats';
import { injectFault } from '@/server/faults';
import { checkStatsKey } from '@/server/stats-key';

import { StatsPanel } from './stats-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Stats',
  // The key travels in the query string: keep it out of Referer headers and indexes.
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

/**
 * Global stats for the last 7 days, for the app's owner: /dashboard/stats?key=<STATS_KEY>.
 * Without the right key (or with no key configured) it's a 404, so random visitors
 * can't tell it exists.
 */
export default async function StatsPage(props: PageProps<'/dashboard/stats'>) {
  const { key } = await props.searchParams;
  const statsKey = typeof key === 'string' ? key : '';
  if (checkStatsKey(statsKey) !== 'ok') notFound();
  await injectFault();
  const stats = await computeStats(getDb());

  return (
    <PageShell width="wide">
      <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Stats</h1>
      <p className="mt-2 text-muted tabular-nums">
        Every decision, last 7 days: {day.format(new Date(stats.from))} to{' '}
        {day.format(new Date(stats.to))} (UTC).
      </p>
      <div className="mt-8">
        <StatsPanel initial={statsResponse(stats)} statsKey={statsKey} />
      </div>
    </PageShell>
  );
}
