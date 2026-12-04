import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { EventKind } from '@/generated/prisma/client';
import type { DbHandle } from '@/lib/db';
import { defined } from '@/lib/defined';
import { generateSlug } from '@/lib/tokens';
import { openTestDb } from '@/server/db/test-db';

import { computeStats, formatStatsReport, statsResponse, statTiles, statsWindow } from './stats';

/**
 * The stats against a hand-built week. Every expected number below is worked out by
 * hand from the fixtures, not by running the code: the comments show the arithmetic.
 *
 * "Now" is Wed 2 Dec 2026 18:00 UTC, so the window runs from Thu 26 Nov 00:00 UTC.
 */
const NOW = new Date('2026-12-02T18:00:00.000Z');
const at = (iso: string) => new Date(`${iso}Z`);

let handle: DbHandle;

type Fixture = {
  created: string;
  voters?: number;
  firstVote?: string;
  decided?: string;
  nobodyHatesIt?: boolean;
  events?: { kind: EventKind; at: string; browser?: string }[];
};

async function decision(fixture: Fixture) {
  const { db } = handle;
  const row = await db.decision.create({
    data: {
      slug: generateSlug(),
      title: 'Fixture',
      category: 'food',
      hostTokenHash: 'a'.repeat(64),
      status: fixture.decided ? 'decided' : 'open',
      createdAt: at(fixture.created),
      firstVoteAt: fixture.firstVote ? at(fixture.firstVote) : null,
      decidedAt: fixture.decided ? at(fixture.decided) : null,
      options: {
        create: [
          { name: 'A', addedBy: 'host', position: 0 },
          { name: 'B', addedBy: 'host', position: 1 },
        ],
      },
    },
    select: { id: true, options: { select: { id: true }, orderBy: { position: 'asc' } } },
  });
  if (fixture.voters) {
    await db.voter.createMany({
      data: Array.from({ length: fixture.voters }, (_, index) => ({
        decisionId: row.id,
        displayName: `Voter ${index + 1}`,
        voterTokenHash: index.toString(16).padStart(64, '0'),
      })),
    });
  }
  if (fixture.decided) {
    await db.result.create({
      data: {
        decisionId: row.id,
        winnerOptionId: defined(row.options[0], 'option A').id,
        nobodyHatesIt: fixture.nobodyHatesIt ?? true,
        explanation: 'Decision: A.',
        explanationSource: 'template',
        engineVersion: '1.0.0',
      },
    });
  }
  if (fixture.events?.length) {
    await db.event.createMany({
      data: fixture.events.map((event) => ({
        decisionId: row.id,
        kind: event.kind,
        createdAt: at(event.at),
        meta: event.browser ? { browser: event.browser } : {},
      })),
    });
  }
  return row.id;
}

beforeAll(async () => {
  handle = await openTestDb();
});
afterAll(async () => {
  await handle.close();
});

describe('statsWindow', () => {
  it('is the 7 UTC days ending today, from midnight', () => {
    const { from, to, days } = statsWindow(NOW);
    expect(from.toISOString()).toBe('2026-11-26T00:00:00.000Z');
    expect(to).toBe(NOW);
    expect(days).toEqual([
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });
});

describe('computeStats', () => {
  it('an empty week: zeros, and no medians or rates to show', async () => {
    const stats = await computeStats(handle.db, { now: NOW });
    expect(stats).toMatchObject({
      created: 0,
      decided: 0,
      medianVoters: null,
      medianDecidedInSeconds: null,
      receiptShareRate: { count: 0, of: 0, rate: null },
      viralLoopRate: { count: 0, of: 0, rate: null },
      nobodyHatesItRate: { count: 0, of: 0, rate: null },
    });
    expect(stats.perDay.map((day) => day.created)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(statTiles(stats).map((tile) => tile.value)).toEqual(['0 / 0', '—', '—', '—', '—', '—']);
  });

  it('matches the hand-computed numbers for the fixture week', async () => {
    // Outside the window (20 Nov): never counted, even though it was decided and shared.
    await decision({
      created: '2026-11-20T10:00:00',
      voters: 4,
      firstVote: '2026-11-20T10:05:00',
      decided: '2026-11-20T10:06:00',
      events: [{ kind: 'receipt_shared', at: '2026-11-20T11:00:00' }],
    });
    // D1, 26 Nov: 3 voters, decided 42 s after the first ballot, nobody hates it, shared.
    await decision({
      created: '2026-11-26T01:00:00',
      voters: 3,
      firstVote: '2026-11-26T01:05:00',
      decided: '2026-11-26T01:05:42',
      nobodyHatesIt: true,
      events: [{ kind: 'receipt_shared', at: '2026-11-26T02:00:00' }],
    });
    // D2, 28 Nov: 5 voters, 120 s, somebody hated it, receipt downloaded.
    await decision({
      created: '2026-11-28T12:00:00',
      voters: 5,
      firstVote: '2026-11-28T12:00:00',
      decided: '2026-11-28T12:02:00',
      nobodyHatesIt: false,
      events: [{ kind: 'receipt_downloaded', at: '2026-11-28T12:30:00' }],
    });
    // D3, 28 Nov: 1 voter, 10 s, nobody hates it, receipt only *viewed* (not a share).
    await decision({
      created: '2026-11-28T13:00:00',
      voters: 1,
      firstVote: '2026-11-28T13:00:00',
      decided: '2026-11-28T13:00:10',
      nobodyHatesIt: true,
      events: [{ kind: 'receipt_viewed', at: '2026-11-28T13:10:00' }],
    });
    // D7, 30 Nov: 2 voters, decided only *after* now (18:30): created but not yet decided.
    await decision({
      created: '2026-11-30T10:00:00',
      voters: 2,
      firstVote: '2026-11-30T10:00:00',
      decided: '2026-12-02T18:30:00',
      nobodyHatesIt: true,
      events: [{ kind: 'receipt_shared', at: '2026-12-02T18:40:00' }],
    });
    // D4, 1 Dec: open, 2 voters. It also carries the "Start your own" fixtures below.
    const d4 = await decision({
      created: '2026-12-01T09:00:00',
      voters: 2,
      firstVote: '2026-12-01T09:01:00',
      events: [
        // C1: A taps at 10:00 and creates at 10:20 (20 min) → converted.
        { kind: 'start_own_clicked', at: '2026-11-27T10:00:00', browser: 'A' },
        { kind: 'decision_created', at: '2026-11-27T10:20:00', browser: 'A' },
        // C2: B creates 45 min later → too late.
        { kind: 'start_own_clicked', at: '2026-11-29T10:00:00', browser: 'B' },
        { kind: 'decision_created', at: '2026-11-29T10:45:00', browser: 'B' },
        // C3: C taps, but D creates → another browser.
        { kind: 'start_own_clicked', at: '2026-12-01T10:00:00', browser: 'C' },
        { kind: 'decision_created', at: '2026-12-01T10:05:00', browser: 'D' },
        // C4: before the window (25 Nov) → not counted at all.
        { kind: 'start_own_clicked', at: '2026-11-25T10:00:00', browser: 'E' },
        { kind: 'decision_created', at: '2026-11-25T10:10:00', browser: 'E' },
        // C5: exactly 30 min → converted (the limit is inclusive).
        { kind: 'start_own_clicked', at: '2026-12-02T10:00:00', browser: 'F' },
        { kind: 'decision_created', at: '2026-12-02T10:30:00', browser: 'F' },
        // C6: no browser id (an event from before ids existed) → can't be matched, not counted.
        { kind: 'start_own_clicked', at: '2026-11-28T10:00:00' },
        { kind: 'decision_created', at: '2026-11-28T10:01:00' },
        // C7: G creates at 18:10, after now → not (yet) converted.
        { kind: 'start_own_clicked', at: '2026-12-02T17:50:00', browser: 'G' },
        { kind: 'decision_created', at: '2026-12-02T18:10:00', browser: 'G' },
        // C8: H's decision came *before* the tap → not converted.
        { kind: 'start_own_clicked', at: '2026-11-30T10:00:00', browser: 'H' },
        { kind: 'decision_created', at: '2026-11-30T09:50:00', browser: 'H' },
      ],
    });
    expect(d4).toBeTruthy();
    // D5, 2 Dec 08:00: open, nobody voted yet.
    await decision({ created: '2026-12-02T08:00:00' });
    // D6, 2 Dec 19:00: after now → not counted.
    await decision({ created: '2026-12-02T19:00:00', voters: 3 });

    const stats = await computeStats(handle.db, { now: NOW });
    expect(stats).toEqual({
      from: '2026-11-26T00:00:00.000Z',
      to: '2026-12-02T18:00:00.000Z',
      // D1, D2, D3, D7, D4, D5
      created: 6,
      // D1, D2, D3 (D7 is decided only after now)
      decided: 3,
      // voters [3, 5, 1, 2, 2, 0] → sorted [0, 1, 2, 2, 3, 5] → (2 + 2) / 2
      medianVoters: 2,
      // [42, 120, 10] → 42
      medianDecidedInSeconds: 42,
      // D1 shared, D2 downloaded, D3 only viewed → 2 of 3
      receiptShareRate: { count: 2, of: 3, rate: 2 / 3 },
      // taps with an id in the window: C1, C2, C3, C5, C7, C8 = 6; converted C1, C5 = 2
      viralLoopRate: { count: 2, of: 6, rate: 2 / 6 },
      // D1 yes, D2 no, D3 yes → 2 of 3
      nobodyHatesItRate: { count: 2, of: 3, rate: 2 / 3 },
      perDay: [
        { day: '2026-11-26', created: 1 }, // D1
        { day: '2026-11-27', created: 0 },
        { day: '2026-11-28', created: 2 }, // D2, D3
        { day: '2026-11-29', created: 0 },
        { day: '2026-11-30', created: 1 }, // D7
        { day: '2026-12-01', created: 1 }, // D4
        { day: '2026-12-02', created: 1 }, // D5 (D6 is after now)
      ],
    });

    // The display strings: what the page shows and `npm run stats` prints.
    expect(statTiles(stats)).toEqual([
      {
        key: 'created',
        label: 'Created / decided',
        value: '6 / 3',
        detail: 'decisions in the last 7 days',
      },
      {
        key: 'voters',
        label: 'Median voters',
        value: '2',
        detail: 'per decision, over 6 decisions',
      },
      {
        key: 'decidedIn',
        label: 'Median decided in',
        value: '42 sec',
        detail: 'from the first ballot to Decide',
      },
      {
        key: 'shareRate',
        label: 'Receipt share rate',
        value: '67%',
        detail: '2 shared or saved, of 3 decided decisions',
      },
      {
        key: 'viralLoop',
        label: 'Viral loop rate',
        value: '33%',
        detail: '2 of 6 “Start your own” taps became a decision within 30 min',
      },
      {
        key: 'nobodyHatesIt',
        label: 'Nobody hates it',
        value: '67%',
        detail: '2 winners with no 👎, of 3 decided decisions',
      },
    ]);

    // The console report has every tile's label and value on one line, and the days.
    const report = formatStatsReport(statsResponse(stats));
    for (const tile of statTiles(stats)) {
      expect(report).toMatch(
        new RegExp(`^  ${tile.label}\\s+${tile.value.replace('/', '\\/')}\\s{3}`, 'm'),
      );
    }
    expect(report).toContain('11-26 1 · 11-27 0 · 11-28 2 · 11-29 0 · 11-30 1 · 12-01 1 · 12-02 1');
    expect(report.split('\n')[0]).toBe(
      'Group Decider, last 7 days (2026-11-26 → 2026-12-02 18:00 UTC)',
    );
  });

  it('an even count takes the middle two: median voters 2.5 shows as "2.5"', () => {
    const tiles = statTiles({
      from: NOW.toISOString(),
      to: NOW.toISOString(),
      created: 2,
      decided: 1,
      medianVoters: 2.5,
      medianDecidedInSeconds: 150,
      receiptShareRate: { count: 1, of: 1, rate: 1 },
      viralLoopRate: { count: 0, of: 1, rate: 0 },
      nobodyHatesItRate: { count: 0, of: 1, rate: 0 },
      perDay: Array.from({ length: 7 }, (_, index) => ({
        day: `2026-12-0${index + 1}`,
        created: 0,
      })),
    });
    expect(tiles.map((tile) => tile.value)).toEqual(['2 / 1', '2.5', '3 min', '100%', '0%', '0%']);
  });
});
