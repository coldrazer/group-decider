import { describe, expect, it } from 'vitest';

import { decide } from '@/domain/engine';
import { DEFAULT_DIETARY_CONFLICTS } from '@/domain/dietary';

import {
  AddOptionInput,
  ApiError,
  CreateDecisionInput,
  DecisionView,
  DIETARY,
  ResultLedger,
  SubmitBallotInput,
  Tag,
  TrackEventInput,
} from '.';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('AddOptionInput', () => {
  it('trims and fills defaults', () => {
    expect(AddOptionInput.parse({ name: '  Pho Saigon ' })).toEqual({
      name: 'Pho Saigon',
      priceTier: null,
      tags: [],
    });
  });

  it('normalises tags and drops duplicates', () => {
    const option = AddOptionInput.parse({
      name: 'Green Bowl',
      tags: ['Veg-Options', 'veg-options', 'outdoor_seating'],
    });
    expect(option.tags).toEqual(['veg-options', 'outdoor_seating']);
  });

  it("accepts the dietary map's tags, hyphens included", () => {
    const tags = Object.values(DEFAULT_DIETARY_CONFLICTS).flatMap(({ blocks, unlessTag }) => [
      ...blocks,
      unlessTag,
    ]);
    for (const tag of tags) expect(Tag.parse(tag)).toBe(tag);
    for (const bad of ['-pizza', 'pizza-', 'veg--options', 'veg options', 'végé']) {
      expect(Tag.safeParse(bad).success).toBe(false);
    }
  });

  it('enforces the column limits', () => {
    expect(AddOptionInput.safeParse({ name: '   ' }).success).toBe(false);
    expect(AddOptionInput.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
    expect(AddOptionInput.safeParse({ name: 'Ok', priceTier: 5 }).success).toBe(false);
    expect(AddOptionInput.safeParse({ name: 'Ok', priceTier: 2.5 }).success).toBe(false);
    expect(AddOptionInput.safeParse({ name: 'Ok', tags: ['has space'] }).success).toBe(false);
  });
});

describe('CreateDecisionInput', () => {
  const valid = {
    title: ' Friday dinner ',
    category: 'food',
    context: '   ',
    options: [{ name: 'Pho Saigon', priceTier: 1 }, { name: 'Taco Loco' }],
  };

  it('accepts a minimal decision and normalises it', () => {
    expect(CreateDecisionInput.parse(valid)).toEqual({
      title: 'Friday dinner',
      category: 'food',
      context: null,
      deadlineAt: null,
      options: [
        { name: 'Pho Saigon', priceTier: 1, tags: [] },
        { name: 'Taco Loco', priceTier: null, tags: [] },
      ],
    });
  });

  it('needs 2–12 options with distinct names', () => {
    expect(CreateDecisionInput.safeParse({ ...valid, options: [{ name: 'Solo' }] }).success).toBe(
      false,
    );
    const options = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Option ${i}` }));
    expect(CreateDecisionInput.safeParse({ ...valid, options: options(12) }).success).toBe(true);
    expect(CreateDecisionInput.safeParse({ ...valid, options: options(13) }).success).toBe(false);

    const duplicate = CreateDecisionInput.safeParse({
      ...valid,
      options: [{ name: 'Taco  Loco' }, { name: 'taco loco ' }],
    });
    expect(duplicate.success).toBe(false);
    expect(duplicate.error?.issues[0]?.path).toEqual(['options', 1, 'name']);
  });

  it('rejects unknown categories, bad deadlines and unknown fields', () => {
    expect(CreateDecisionInput.safeParse({ ...valid, category: 'movies' }).success).toBe(false);
    expect(CreateDecisionInput.safeParse({ ...valid, deadlineAt: 'tomorrow' }).success).toBe(false);
    expect(CreateDecisionInput.safeParse({ ...valid, hostTokenHash: 'x' }).success).toBe(false);
    expect(
      CreateDecisionInput.parse({ ...valid, deadlineAt: '2026-12-04T19:00:00.000Z' }).deadlineAt,
    ).toBe('2026-12-04T19:00:00.000Z');
  });
});

describe('SubmitBallotInput', () => {
  const ballot = {
    name: ' Maya ',
    votes: { [uuid(1)]: 1, [uuid(2)]: 0, [uuid(3)]: -1 },
    vetoOptionId: uuid(3),
    maxPrice: 2,
    dietary: ['vegetarian', 'vegetarian', 'gluten-free'],
    note: '',
  };

  it('accepts a full ballot and normalises it', () => {
    expect(SubmitBallotInput.parse(ballot)).toEqual({
      name: 'Maya',
      votes: { [uuid(1)]: 1, [uuid(2)]: 0, [uuid(3)]: -1 },
      vetoOptionId: uuid(3),
      maxPrice: 2,
      dietary: ['vegetarian', 'gluten-free'],
      note: null,
    });
  });

  it('offers exactly the dietary needs the engine knows', () => {
    expect([...DIETARY].sort()).toEqual(Object.keys(DEFAULT_DIETARY_CONFLICTS).sort());
  });

  it('defaults to no veto, no limits', () => {
    expect(SubmitBallotInput.parse({ name: 'Sam', votes: {} })).toEqual({
      name: 'Sam',
      votes: {},
      vetoOptionId: null,
      maxPrice: null,
      dietary: [],
      note: null,
    });
  });

  it('only allows 👍 😐 👎 keyed by option id', () => {
    expect(SubmitBallotInput.safeParse({ ...ballot, votes: { [uuid(1)]: 2 } }).success).toBe(false);
    expect(SubmitBallotInput.safeParse({ ...ballot, votes: { 'Pho Saigon': 1 } }).success).toBe(
      false,
    );
  });

  it('rejects unknown dietary needs, long names and long notes', () => {
    expect(SubmitBallotInput.safeParse({ ...ballot, dietary: ['paleo'] }).success).toBe(false);
    expect(SubmitBallotInput.safeParse({ ...ballot, dietary: ['gluten_free'] }).success).toBe(
      false,
    );
    expect(SubmitBallotInput.safeParse({ ...ballot, name: 'x'.repeat(25) }).success).toBe(false);
    expect(SubmitBallotInput.safeParse({ ...ballot, note: 'x'.repeat(141) }).success).toBe(false);
    expect(SubmitBallotInput.safeParse({ ...ballot, vetoOptionId: 'Green Bowl' }).success).toBe(
      false,
    );
  });
});

describe('views', () => {
  const view = {
    slug: 'friday27',
    title: 'Friday dinner',
    category: 'food',
    context: null,
    status: 'open',
    deadlineAt: null,
    createdAt: '2026-12-02T01:00:00.000Z',
    firstVoteAt: null,
    decidedAt: null,
    options: [],
    voters: [],
    result: null,
    viewer: { isHost: false, ballot: null },
  };
  const voter = {
    id: uuid(9),
    displayName: 'Maya',
    submitted: true,
    submittedAt: view.createdAt,
    ballot: null,
  };

  it('DecisionView refuses any field it does not declare, such as a token hash', () => {
    expect(DecisionView.safeParse({ ...view, voters: [voter] }).success).toBe(true);
    expect(DecisionView.safeParse({ ...view, hostTokenHash: 'a'.repeat(64) }).success).toBe(false);
    expect(
      DecisionView.safeParse({ ...view, voters: [{ ...voter, voterTokenHash: 'a'.repeat(64) }] })
        .success,
    ).toBe(false);
    expect(
      DecisionView.safeParse({ ...view, viewer: { isHost: false, ballot: null, token: 'x' } })
        .success,
    ).toBe(false);
  });

  it("never carries another voter's limits or note", () => {
    const leaky = { ...voter, ballot: { votes: {}, vetoOptionId: null, maxPrice: 2 } };
    expect(DecisionView.safeParse({ ...view, voters: [leaky] }).success).toBe(false);
  });

  it("ResultLedger accepts the engine's output as stored, and nothing else", () => {
    const [a, b, c] = [uuid(1), uuid(2), uuid(3)];
    const result = decide({
      options: [
        { id: a, name: 'Pho', priceTier: 1, tags: [], createdAt: new Date(0) },
        { id: b, name: 'Pizza', priceTier: 2, tags: ['pizza'], createdAt: new Date(1) },
        { id: c, name: 'Sushi', priceTier: 4, tags: [], createdAt: new Date(2) },
      ],
      voters: [
        {
          id: uuid(9),
          name: 'Jules',
          votes: { [a]: 0, [b]: 1, [c]: 1 },
          vetoOptionId: null,
          maxPrice: 2,
          dietary: ['gluten-free'],
        },
      ],
      dietaryConflicts: DEFAULT_DIETARY_CONFLICTS,
    });
    const ledger = {
      eliminated: result.eliminated,
      relaxations: result.relaxations,
      compromises: result.compromises,
      scores: result.ranking,
    };
    expect(ResultLedger.parse(ledger)).toEqual(ledger);
    expect(result.eliminated.map(({ name }) => name)).toEqual(['Pizza', 'Sushi']);

    const reason = { rule: 'vibes', voterId: uuid(9), text: 'Bad vibes' };
    expect(
      ResultLedger.safeParse({
        ...ledger,
        eliminated: [{ optionId: a, name: 'Pho', reasons: [reason] }],
      }).success,
    ).toBe(false);
  });
});

describe('API contracts', () => {
  it('TrackEventInput takes the five browser events, and a channel only for shares', () => {
    expect(TrackEventInput.parse({ kind: 'receipt_viewed' })).toEqual({ kind: 'receipt_viewed' });
    expect(TrackEventInput.parse({ kind: 'ballot_opened' })).toEqual({ kind: 'ballot_opened' });
    expect(TrackEventInput.parse({ kind: 'receipt_shared', channel: 'copy' }).channel).toBe('copy');
    for (const kind of ['decided', 'vote_submitted', 'decision_created', 'nope']) {
      expect(TrackEventInput.safeParse({ kind }).success).toBe(false);
    }
    expect(TrackEventInput.safeParse({ kind: 'receipt_viewed', channel: 'copy' }).success).toBe(
      false,
    );
  });

  it('ApiError is { error: { code, message } }', () => {
    expect(ApiError.safeParse({ error: { code: 'not_found', message: 'Nope.' } }).success).toBe(
      true,
    );
    expect(ApiError.safeParse({ error: { code: 'teapot', message: 'Nope.' } }).success).toBe(false);
  });
});
