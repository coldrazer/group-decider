import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CreateDecisionInput } from '@/contracts';
import type { DbHandle } from '@/lib/db';

import { openTestDb } from './db/test-db';
import { agentTextWaitMs } from './verdict';
import { createDecision } from './writes';
import { formatDay, formatWhen } from '@/lib/format';

/**
 * Reproducing tests for the bugs in DEBUG_LOG.md, kept as regression tests: each failed
 * before its fix.
 */

let handle: DbHandle;
beforeAll(async () => {
  handle = await openTestDb();
});
afterAll(async () => {
  await handle.close();
});

describe('BUG-1: the result page stopped waiting before a slow verdict could land', () => {
  it('keeps waiting through a timed-out first attempt and a successful retry', () => {
    const decidedAt = '2026-12-02T18:00:00.000Z';
    const loadedAt = Date.parse(decidedAt) + 1_000; // the host lands on the page a second later
    // The adapter: first attempt times out at 8 s, the retry answers at ~15 s.
    expect(agentTextWaitMs('template', decidedAt, loadedAt)).toBeGreaterThan(15_000);
    // Already written, or long past: nothing to wait for.
    expect(agentTextWaitMs('agent', decidedAt, loadedAt)).toBe(0);
    expect(agentTextWaitMs('template', decidedAt, loadedAt + 60_000)).toBe(0);
  });
});

describe('BUG-2: a deadline in the past was accepted by the API', () => {
  const now = new Date('2026-12-02T18:00:00.000Z');
  const input = (deadlineAt: string) =>
    CreateDecisionInput.parse({
      title: 'Friday dinner',
      category: 'food',
      deadlineAt,
      options: [{ name: 'Pho' }, { name: 'Tacos' }],
    });

  it('refuses one that has already passed', async () => {
    await expect(
      createDecision(handle.db, input('2026-12-02T17:59:00.000Z'), { now }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('refuses one more than a year out, and takes a normal one', async () => {
    await expect(
      createDecision(handle.db, input('2028-01-01T00:00:00.000Z'), { now }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(
      createDecision(handle.db, input('2026-12-02T19:00:00.000Z'), { now }),
    ).resolves.toMatchObject({ slug: expect.any(String) });
  });
});

describe('BUG-6: times were shown in UTC, so a Pacific evening printed as tomorrow', () => {
  // 8 pm on Dec 1 in California is 04:00 UTC on Dec 2.
  const decidedAt = '2026-12-02T04:00:00.000Z';
  const clean = (text: string) => text.replace(/ /g, ' ');

  it('formats in the viewer’s time zone', () => {
    expect(clean(formatWhen(decidedAt, 'America/Los_Angeles'))).toBe('Dec 1, 2026, 8:00 PM');
    expect(formatDay(decidedAt, 'America/Los_Angeles')).toBe('Dec 1, 2026');
    // Before the browser says where it is (the server render), UTC, labelled as such.
    expect(clean(formatWhen(decidedAt))).toBe('Dec 2, 2026, 4:00 AM UTC');
  });
});

describe('AUDIT: hand-typed options get the tags their name implies', () => {
  it('a typed "Prime Steakhouse" is a steakhouse, so a vegetarian limit can rule it out', async () => {
    const { slug } = await createDecision(
      handle.db,
      CreateDecisionInput.parse({
        title: 'Friday dinner',
        category: 'food',
        options: [{ name: 'Prime Steakhouse' }, { name: 'Green Bowl', tags: ['veg-options'] }],
      }),
    );
    const options = await handle.db.option.findMany({
      where: { decision: { slug } },
      select: { name: true, tags: true },
      orderBy: { position: 'asc' },
    });
    expect(options).toEqual([
      { name: 'Prime Steakhouse', tags: ['steakhouse'] },
      { name: 'Green Bowl', tags: ['veg-options'] },
    ]);
  });
});
