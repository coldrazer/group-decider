import { describe, expect, it } from 'vitest';

import { SubmitBallotInput } from '@/contracts';
import { DEFAULT_DIETARY_CONFLICTS } from '@/domain/dietary';
import { decide } from '@/domain/engine';

import { DemoError, parseArgs } from './lib/demo-client';
import { DEMO_DECISION, DEMO_VOTERS, demoBallots, randomBallots } from './lib/demo-election';

const ids = Object.fromEntries(
  DEMO_DECISION.options.map((option) => [option.name, `id-${option.name}`]),
);

describe('the demo election', () => {
  const result = decide({
    options: DEMO_DECISION.options.map((option, index) => ({
      id: ids[option.name] as string,
      name: option.name,
      priceTier: option.priceTier,
      tags: option.tags,
      createdAt: new Date(index),
    })),
    voters: DEMO_VOTERS.map((voter) => ({
      id: voter.name,
      name: voter.name,
      votes: Object.fromEntries(
        DEMO_DECISION.options.map((option, index) => [
          ids[option.name] as string,
          voter.ratings[index] as -1 | 0 | 1,
        ]),
      ),
      vetoOptionId: voter.veto ? (ids[voter.veto] as string) : null,
      maxPrice: voter.maxPrice ?? null,
      dietary: voter.dietary ?? [],
    })),
    dietaryConflicts: DEFAULT_DIETARY_CONFLICTS,
  });

  it('has Sushi Zen at three 👍 and two 👎, and Pho Saigon at only 😐 and 👍', () => {
    const [sushi, pho] = [0, 1].map((index) => DEMO_VOTERS.map((voter) => voter.ratings[index]));
    expect([sushi?.filter((r) => r === 1).length, sushi?.filter((r) => r === -1).length]).toEqual([
      3, 2,
    ]);
    expect(pho?.every((rating) => rating === 0 || rating === 1)).toBe(true);
  });

  it('is won by Pho Saigon over Sushi Zen, with the steakhouse ruled out', () => {
    expect(result.winner.name).toBe('Pho Saigon');
    expect(result.ranking.map((score) => score.name)).toEqual([
      'Pho Saigon',
      'Sushi Zen',
      'Taco Loco',
    ]);
    expect(result.nobodyHatesIt).toBe(true);
    expect(result.eliminated).toMatchObject([
      {
        name: 'Prime Steakhouse',
        reasons: [
          { text: 'Vetoed by Alex' },
          { text: "Over Jordan's budget" },
          { text: 'No vegetarian options for Sam' },
        ],
      },
    ]);
    expect(result.compromises.map((entry) => entry.voterName)).toEqual(['Alex', 'Riley']);
  });

  it('makes ballot bodies the API accepts', () => {
    for (const ballot of demoBallots(
      Object.fromEntries(DEMO_DECISION.options.map((option) => [option.name, crypto.randomUUID()])),
    )) {
      expect(SubmitBallotInput.safeParse(ballot).success).toBe(true);
    }
  });
});

describe('randomBallots', () => {
  const options = Array.from({ length: 5 }, (_, n) => ({
    id: crypto.randomUUID(),
    name: `Spot ${n}`,
  }));

  it('makes valid ballots that only name the decision’s options', () => {
    const ballots = randomBallots(options, 30, { seed: 1 });
    expect(ballots).toHaveLength(30);
    const known = new Set(options.map((option) => option.id));
    for (const ballot of ballots) {
      const parsed = SubmitBallotInput.parse(ballot);
      expect(Object.keys(parsed.votes).every((id) => known.has(id))).toBe(true);
      if (parsed.vetoOptionId) expect(parsed.votes[parsed.vetoOptionId]).toBe(-1); // vetoes what they disliked
    }
    expect(new Set(ballots.map((ballot) => ballot.name)).size).toBe(30);
  });

  it('is the same crowd for the same seed, and a mix of ratings, vetoes and limits', () => {
    expect(randomBallots(options, 20, { seed: 7 })).toEqual(
      randomBallots(options, 20, { seed: 7 }),
    );
    expect(randomBallots(options, 20, { seed: 7 })).not.toEqual(
      randomBallots(options, 20, { seed: 8 }),
    );
    const ballots = randomBallots(options, 200, { seed: 3 });
    const ratings = new Set(ballots.flatMap((ballot) => Object.values(ballot.votes)));
    expect([...ratings].sort()).toEqual([-1, 0, 1]);
    expect(ballots.some((ballot) => ballot.vetoOptionId)).toBe(true);
    expect(ballots.some((ballot) => ballot.vetoOptionId === null)).toBe(true);
    expect(ballots.some((ballot) => ballot.maxPrice !== null)).toBe(true);
    expect(ballots.some((ballot) => ballot.dietary?.length)).toBe(true);
  });

  it('avoids names already on the list, and numbers extras when the pool runs out', () => {
    const ballots = randomBallots(options, 40, { seed: 2, takenNames: ['Maya', 'theo'] });
    const names = ballots.map((ballot) => ballot.name);
    expect(names.slice(0, 28)).not.toContain('Maya');
    expect(names.slice(0, 28)).not.toContain('Theo');
    expect(names.slice(28).every((name) => /\d$/.test(name))).toBe(true);
  });
});

describe('parseArgs', () => {
  it('reads values and flags, and refuses anything else', () => {
    expect(
      parseArgs(['--slug', 'abc', '--decide'], { slug: 'value', decide: 'flag', url: 'value' }),
    ).toEqual({
      slug: 'abc',
      decide: true,
    });
    expect(() => parseArgs(['--nope'], { slug: 'value' })).toThrow(DemoError);
    expect(() => parseArgs(['--slug'], { slug: 'value' })).toThrow('--slug needs a value');
    expect(() => parseArgs(['--slug', '--decide'], { slug: 'value', decide: 'flag' })).toThrow(
      DemoError,
    );
    expect(() => parseArgs(['constructor'], {})).toThrow(DemoError);
  });
});
