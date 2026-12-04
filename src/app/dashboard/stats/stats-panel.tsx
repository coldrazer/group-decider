'use client';

import Link from 'next/link';

import { StatsResponse } from '@/contracts';
import { Sparkline } from '@/components/sparkline';
import { EmptyState, StaleBanner } from '@/components/ui/states';
import { usePoll } from '@/lib/use-poll';

export const STATS_POLL_MS = 30_000;

const clock = (date: Date) =>
  date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

/**
 * The 7-day stats as tiles. The tiles' text is made on the server (src/lib/stats.ts,
 * statTiles), the same text `npm run stats` prints; this only lays it out. Refreshes
 * every 30 s, with the stale banner after three failures.
 */
export function StatsPanel({ initial, statsKey }: { initial: StatsResponse; statsKey: string }) {
  const { data, stale, lastSuccess, refresh } = usePoll(
    initial,
    async (signal) => {
      const response = await fetch('/api/stats', {
        cache: 'no-store',
        headers: { 'x-stats-key': statsKey },
        signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return StatsResponse.parse(await response.json());
    },
    { intervalMs: STATS_POLL_MS },
  );
  const { stats, tiles } = data;

  return (
    <div className="space-y-4">
      {stale && <StaleBanner since={clock(lastSuccess)} onRetry={refresh} />}
      {stats.created === 0 ? (
        <EmptyState
          icon="📊"
          title="No decisions yet — start one"
          action={
            <Link href="/new" className="btn btn-primary">
              Start a decision
            </Link>
          }
        >
          Nothing was created in the last 7 days, so there&rsquo;s nothing to count yet.
        </EmptyState>
      ) : (
        <ul aria-label="Stats" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {tiles.map((tile) => (
            <li
              key={tile.key}
              data-stat={tile.key}
              className={`card flex flex-col p-4 ${tile.key === 'created' ? 'col-span-2 lg:col-span-1' : ''}`}
            >
              <p className="text-caption font-semibold text-muted">{tile.label}</p>
              <p
                className="mt-1 font-display text-3xl font-extrabold tracking-tight tabular-nums"
                data-testid="stat-value"
              >
                {tile.value}
              </p>
              <p className="mt-1 text-caption text-muted tabular-nums">{tile.detail}</p>
              {tile.key === 'created' && <Sparkline days={stats.perDay} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
