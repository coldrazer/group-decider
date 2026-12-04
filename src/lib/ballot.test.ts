import { describe, expect, it } from 'vitest';

import type { OwnBallot } from '@/contracts';

import { draftFrom, isDirty, ratedCount, rollbackTaps } from './ballot';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

const saved: OwnBallot = {
  voterId: '00000000-0000-4000-8000-000000000001',
  displayName: 'Alex',
  votes: { [A]: 1, [B]: -1 },
  vetoOptionId: C,
  maxPrice: 2,
  dietary: ['vegetarian'],
  note: null,
  submittedAt: '2026-12-02T19:00:00.000Z',
};

describe('ballot form helpers', () => {
  it('a fresh form starts from the saved ballot and is clean', () => {
    const draft = draftFrom(saved);
    expect(isDirty(draft, saved)).toBe(false);
    expect(isDirty(draftFrom(null), null)).toBe(true);
  });

  it('compares the way the API stores things (trimmed, order-free)', () => {
    const draft = draftFrom(saved);
    expect(isDirty({ ...draft, name: '  Alex ' }, saved)).toBe(false);
    expect(isDirty({ ...draft, note: '   ' }, saved)).toBe(false);
    expect(isDirty({ ...draft, votes: { [B]: -1, [A]: 1 } }, saved)).toBe(false);
    expect(isDirty({ ...draft, name: 'Alexa' }, saved)).toBe(true);
    expect(isDirty({ ...draft, votes: { [A]: 1 } }, saved)).toBe(true);
    expect(isDirty({ ...draft, veto: null }, saved)).toBe(true);
    expect(isDirty({ ...draft, maxPrice: null }, saved)).toBe(true);
    expect(isDirty({ ...draft, dietary: ['vegan'] }, saved)).toBe(true);
    expect(isDirty({ ...draft, note: 'hi' }, saved)).toBe(true);
  });

  it('a failed save rolls back exactly the taps it carried', () => {
    const server = { votes: { [A]: 1 as const }, veto: null };
    const attempted = { votes: { [A]: -1 as const, [B]: 1 as const }, veto: C };
    // The voter hasn't touched anything since: everything goes back.
    expect(rollbackTaps(attempted, attempted, server)).toEqual(server);
    // They re-rated A since: A keeps their newer choice, B and the veto roll back.
    expect(rollbackTaps({ ...attempted, votes: { [A]: 0, [B]: 1 } }, attempted, server)).toEqual({
      votes: { [A]: 0 },
      veto: null,
    });
    // A tap made after the failed save was sent is never touched.
    expect(
      rollbackTaps({ votes: { ...attempted.votes, [C]: 1 }, veto: C }, attempted, server),
    ).toEqual({ votes: { [A]: 1, [C]: 1 }, veto: null });
    // Clearing a rating that failed to save brings it back.
    expect(rollbackTaps({ votes: {}, veto: null }, { votes: {}, veto: null }, server)).toEqual(
      server,
    );
  });

  it('drops a stored dietary need the ballot no longer accepts (BUG-4)', () => {
    const draft = draftFrom({ ...saved, dietary: ['vegetarian', 'kosher'] });
    expect(draft.dietary).toEqual(['vegetarian']);
  });

  it('counts rated options', () => {
    expect(ratedCount({ [A]: 0, [B]: 1 }, [A, B, C])).toBe(2);
    expect(ratedCount({ [C]: 1 }, [A, B])).toBe(0);
  });
});
