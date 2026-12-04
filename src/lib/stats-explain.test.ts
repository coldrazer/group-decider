import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import type { DbHandle } from '@/lib/db';
import { openTestDb } from '@/server/db/test-db';

import { cohortQuery, perDayQuery, statsWindow, viralQuery } from './stats';

/**
 * The stats queries use the indexes meant for them: decision(created_at) to pick the
 * week's decisions, event(kind, created_at) to pick the week's "Start your own" taps and
 * to find the decision each one led to. With a handful of rows Postgres rightly scans
 * whole tables, so this builds 90 days of history first (20,000 decisions, 60,000
 * events) and ANALYZEs, then EXPLAINs exactly the SQL computeStats runs.
 */
const NOW = new Date('2026-12-02T18:00:00.000Z');
let handle: DbHandle;

beforeAll(async () => {
  handle = await openTestDb();
  const { db } = handle;
  // Slugs: the row number written in the slug alphabet, 5 bits per character.
  await db.$executeRaw`
    INSERT INTO decision (slug, title, category, host_token_hash, created_at)
    SELECT (SELECT string_agg(substr('23456789abcdefghijkmnpqrstuvwxyz', ((g >> (5 * i)) & 31) + 1, 1), '' ORDER BY i)
            FROM generate_series(0, 7) AS i),
           'History', 'food', repeat('b', 64),
           ${NOW}::timestamptz - (g % 90) * interval '1 day' - (g % 1440) * interval '1 minute'
    FROM generate_series(1000000, 1019999) AS g`;
  await db.$executeRaw`
    INSERT INTO event (decision_id, kind, created_at, meta)
    SELECT d.id,
           (ARRAY['receipt_viewed', 'vote_submitted', 'decision_created', 'start_own_clicked']::event_kind[])[1 + (k % 4)],
           d.created_at + k * interval '1 minute',
           jsonb_build_object('browser', md5(d.id::text || k))
    FROM decision d, generate_series(1, 3) AS k`;
  await db.$executeRawUnsafe('ANALYZE');
}, 120_000);

afterAll(async () => {
  await handle.close();
});

async function plan(query: Prisma.Sql) {
  const rows = await handle.db.$queryRaw<{ 'QUERY PLAN': string }[]>(Prisma.sql`EXPLAIN ${query}`);
  return rows.map((row) => row['QUERY PLAN']).join('\n');
}

describe('stats queries use their indexes', () => {
  const { from, to } = statsWindow(NOW);

  it('the week’s decisions come from decision_created_at_idx', async () => {
    const cohort = await plan(cohortQuery(from, to));
    const perDay = await plan(perDayQuery(from, to));
    console.info(`EXPLAIN cohort query:\n${cohort}\n\nEXPLAIN per-day query:\n${perDay}`);
    expect(cohort).toContain('decision_created_at_idx');
    expect(perDay).toContain('decision_created_at_idx');
    expect(cohort).not.toMatch(/Seq Scan on decision\b/);
  });

  it('the week’s taps, and the decisions they led to, come from event_kind_created_at_idx', async () => {
    const viral = await plan(viralQuery(from, to));
    console.info(`EXPLAIN viral-loop query:\n${viral}`);
    expect(viral).toContain('event_kind_created_at_idx');
    expect(viral).not.toMatch(/Seq Scan on event\b/);
  });
});
