import type { Ratio, StatsResponse, StatsView, StatTile } from '@/contracts';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';

import { formatDuration } from './format';

/**
 * Group Decider's global stats for the last 7 days: plain SQL (parameterized
 * `$queryRaw`), one shared module for GET /api/stats, the /dashboard/stats page and
 * `npm run stats`, so all three print the same numbers.
 *
 * The cohort is every decision created in the window: from midnight UTC six days ago
 * until `now`, so the window holds exactly the seven days the sparkline shows. "Decided"
 * means decided by `now`. Selecting the cohort by `created_at` (and events by
 * `(kind, created_at)`) lets Postgres use the indexes `decision_created_at_idx` and
 * `event_kind_created_at_idx` (checked with EXPLAIN in stats.test.ts).
 */

export const STATS_DAYS = 7;
/** How soon after "Start your own" a new decision counts as the loop working. */
export const VIRAL_WINDOW_MINUTES = 30;
const DAY_MS = 86_400_000;

export function statsWindow(now: Date) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const from = new Date(today - (STATS_DAYS - 1) * DAY_MS);
  const days = Array.from({ length: STATS_DAYS }, (_, index) =>
    new Date(from.getTime() + index * DAY_MS).toISOString().slice(0, 10),
  );
  return { from, to: now, days };
}

// ── Queries (exported so the tests can EXPLAIN exactly what runs) ──────────────────

export const cohortQuery = (from: Date, to: Date) => Prisma.sql`
  WITH cohort AS (
    SELECT d.id,
           d.first_vote_at,
           d.decided_at,
           (d.decided_at IS NOT NULL AND d.decided_at <= ${to}::timestamptz) AS is_decided,
           (SELECT count(*) FROM voter v WHERE v.decision_id = d.id)::int AS voters
    FROM decision d
    WHERE d.created_at >= ${from}::timestamptz
      AND d.created_at <= ${to}::timestamptz
  )
  SELECT
    count(*)::int AS created,
    (count(*) FILTER (WHERE c.is_decided))::int AS decided,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY c.voters) AS median_voters,
    percentile_cont(0.5) WITHIN GROUP (
      ORDER BY greatest(0, extract(epoch FROM c.decided_at - c.first_vote_at))::float8
    ) FILTER (WHERE c.is_decided AND c.first_vote_at IS NOT NULL) AS median_decided_in,
    (count(*) FILTER (WHERE c.is_decided AND EXISTS (
      SELECT 1 FROM event e
      WHERE e.decision_id = c.id
        AND e.kind IN ('receipt_shared', 'receipt_downloaded')
        AND e.created_at <= ${to}::timestamptz
    )))::int AS shared,
    (count(*) FILTER (WHERE c.is_decided AND r.nobody_hates_it))::int AS nobody_hates_it
  FROM cohort c
  LEFT JOIN result r ON r.decision_id = c.id
`;

export const perDayQuery = (from: Date, to: Date) => Prisma.sql`
  SELECT floor(extract(epoch FROM d.created_at - ${from}::timestamptz) / 86400)::int AS day,
         count(*)::int AS created
  FROM decision d
  WHERE d.created_at >= ${from}::timestamptz
    AND d.created_at <= ${to}::timestamptz
  GROUP BY 1
  ORDER BY 1
`;

/**
 * Taps on "Start your own" in the window that carried a browser id (older events have
 * none and can't be matched), and how many were followed, from the same browser, by a
 * new decision within 30 minutes.
 */
export const viralQuery = (from: Date, to: Date) => Prisma.sql`
  SELECT count(*)::int AS clicks,
    (count(*) FILTER (WHERE EXISTS (
      SELECT 1 FROM event made
      WHERE made.kind = 'decision_created'
        AND made.created_at >= click.created_at
        AND made.created_at <= click.created_at + interval '30 minutes' -- VIRAL_WINDOW_MINUTES
        AND made.created_at <= ${to}::timestamptz
        AND made.meta->>'browser' = click.meta->>'browser'
    )))::int AS converted
  FROM event click
  WHERE click.kind = 'start_own_clicked'
    AND click.created_at >= ${from}::timestamptz
    AND click.created_at <= ${to}::timestamptz
    AND click.meta->>'browser' IS NOT NULL
`;

type CohortRow = {
  created: number;
  decided: number;
  median_voters: number | null;
  median_decided_in: number | null;
  shared: number;
  nobody_hates_it: number;
};

const ratio = (count: number, of: number): Ratio => ({ count, of, rate: of ? count / of : null });
const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export async function computeStats(
  db: PrismaClient,
  { now = new Date() }: { now?: Date } = {},
): Promise<StatsView> {
  const { from, to, days } = statsWindow(now);
  const [[cohort], perDay, [viral]] = await Promise.all([
    db.$queryRaw<CohortRow[]>(cohortQuery(from, to)),
    db.$queryRaw<{ day: number; created: number }[]>(perDayQuery(from, to)),
    db.$queryRaw<{ clicks: number; converted: number }[]>(viralQuery(from, to)),
  ]);
  const byDay = new Map(perDay.map((row) => [Number(row.day), Number(row.created)]));
  const decided = Number(cohort?.decided ?? 0);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    created: Number(cohort?.created ?? 0),
    decided,
    medianVoters: num(cohort?.median_voters),
    medianDecidedInSeconds: num(cohort?.median_decided_in),
    receiptShareRate: ratio(Number(cohort?.shared ?? 0), decided),
    viralLoopRate: ratio(Number(viral?.converted ?? 0), Number(viral?.clicks ?? 0)),
    nobodyHatesItRate: ratio(Number(cohort?.nobody_hates_it ?? 0), decided),
    perDay: days.map((day, index) => ({ day, created: byDay.get(index) ?? 0 })),
  };
}

// ── Display: the same strings for the page and the console ─────────────────────────

const NONE = '—';
const percent = ({ rate }: Ratio) => (rate === null ? NONE : `${Math.round(rate * 100)}%`);
/** 2 → "2", 2.5 → "2.5". */
const decimal = (value: number | null) =>
  value === null ? NONE : Number.isInteger(value) ? String(value) : value.toFixed(1);
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export function statTiles(stats: StatsView): StatTile[] {
  const decidedNote = stats.decided
    ? `of ${plural(stats.decided, 'decided decision')}`
    : 'nothing decided yet';
  return [
    {
      key: 'created',
      label: 'Created / decided',
      value: `${stats.created} / ${stats.decided}`,
      detail: `decisions in the last ${STATS_DAYS} days`,
    },
    {
      key: 'voters',
      label: 'Median voters',
      value: decimal(stats.medianVoters),
      detail: stats.created
        ? `per decision, over ${plural(stats.created, 'decision')}`
        : 'no decisions yet',
    },
    {
      key: 'decidedIn',
      label: 'Median decided in',
      value:
        stats.medianDecidedInSeconds === null ? NONE : formatDuration(stats.medianDecidedInSeconds),
      detail: 'from the first ballot to Decide',
    },
    {
      key: 'shareRate',
      label: 'Receipt share rate',
      value: percent(stats.receiptShareRate),
      detail: `${stats.receiptShareRate.count} shared or saved, ${decidedNote}`,
    },
    {
      key: 'viralLoop',
      label: 'Viral loop rate',
      value: percent(stats.viralLoopRate),
      detail: `${stats.viralLoopRate.count} of ${plural(stats.viralLoopRate.of, '“Start your own” tap')} became a decision within ${VIRAL_WINDOW_MINUTES} min`,
    },
    {
      key: 'nobodyHatesIt',
      label: 'Nobody hates it',
      value: percent(stats.nobodyHatesItRate),
      detail: `${plural(stats.nobodyHatesItRate.count, 'winner')} with no 👎, ${decidedNote}`,
    },
  ];
}

export const statsResponse = (stats: StatsView): StatsResponse => ({
  stats,
  tiles: statTiles(stats),
});

/** What `npm run stats` prints: the tiles, one per line, then the days. */
export function formatStatsReport({ stats, tiles }: StatsResponse): string {
  const width = Math.max(...tiles.map((tile) => tile.label.length));
  const until = stats.to.slice(0, 16).replace('T', ' ');
  return [
    `Group Decider, last ${STATS_DAYS} days (${stats.from.slice(0, 10)} → ${until} UTC)`,
    '',
    ...tiles.map(
      (tile) => `  ${tile.label.padEnd(width)}  ${tile.value.padStart(7)}   ${tile.detail}`,
    ),
    '',
    `  ${'Per day'.padEnd(width)}  ${stats.perDay.map((day) => `${day.day.slice(5)} ${day.created}`).join(' · ')}`,
  ].join('\n');
}
