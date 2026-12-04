import { describe, expect, it } from 'vitest';

import type { ResultView } from '@/contracts';

type Reasons = ResultView['eliminated'][number]['reasons'];

import { MAX_RULED_OUT_LINES, receiptData, revealReel, shareSummary, shareTitle } from './receipt';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const option = (n: number, name: string) => ({ id: id(n), name, priceTier: null });

const result: ResultView = {
  slug: 'k7x2pqmz',
  title: 'Friday dinner',
  decidedAt: '2026-12-02T19:00:42.000Z',
  voterCount: 5,
  winner: option(2, 'Pho Saigon'),
  runnerUp: option(1, 'Sushi Zen'),
  nobodyHatesIt: true,
  ranking: [],
  eliminated: [
    {
      option: option(4, 'Prime Steakhouse'),
      reasons: [
        { rule: 'veto', voterId: id(91), text: 'Vetoed by Alex' },
        { rule: 'budget', voterId: id(92), text: "Over Jordan's budget" },
      ],
    },
    {
      option: option(5, 'BBQ Barn'),
      reasons: [{ rule: 'dietary', voterId: id(93), text: 'No vegetarian options for Sam' }],
    },
  ],
  relaxations: [],
  compromises: [
    {
      voterId: id(91),
      voterName: 'Alex',
      winnerVote: 0,
      bestVote: 1,
      gap: 1,
      bestOption: option(1, 'Sushi Zen'),
    },
  ],
  explanation: 'Decision: Pho Saigon.',
  explanationSource: 'template',
  engineVersion: '1.0.0',
};

describe('receiptData', () => {
  it('prints what the brief asks for', () => {
    const receipt = receiptData(result, {
      firstVoteAt: '2026-12-02T19:00:00.000Z',
      origin: 'https://decide.example.com/',
    });
    expect(receipt).toMatchObject({
      title: 'Friday dinner',
      people: 5,
      decidedAt: '2026-12-02T19:00:42.000Z',
      winner: 'Pho Saigon',
      nobodyHatesIt: true,
      mvp: 'Alex',
      decidedIn: '42 sec',
      origin: 'decide.example.com',
      link: 'https://decide.example.com/d/k7x2pqmz/receipt',
      moreRuledOut: 0,
    });
    expect(receipt.ruledOut).toEqual([
      { icon: '🚫', name: 'Prime Steakhouse', why: 'Vetoed by Alex +1' },
      { icon: '🥗', name: 'BBQ Barn', why: 'No vegetarian options for Sam' },
    ]);
    expect(shareTitle(receipt)).toBe('🏆 Pho Saigon won Friday dinner');
    expect(shareSummary(receipt)).toBe('Nobody hates it 💚 · 5 people · decided in 42 sec');
  });

  it('caps the ruled-out lines and counts the rest; copes with nobody compromising', () => {
    const budget: Reasons = [{ rule: 'budget', voterId: id(92), text: "Over Jordan's budget" }];
    const many = Array.from({ length: 7 }, (_, n) => ({
      option: option(10 + n, `Place ${n}`),
      reasons: budget,
    }));
    const receipt = receiptData(
      { ...result, eliminated: many, compromises: [], nobodyHatesIt: false, voterCount: 1 },
      { firstVoteAt: null, origin: 'http://localhost:3000' },
    );
    expect(receipt.ruledOut).toHaveLength(MAX_RULED_OUT_LINES);
    expect(receipt.ruledOut[0]?.icon).toBe('💸');
    expect(receipt.moreRuledOut).toBe(7 - MAX_RULED_OUT_LINES);
    expect(receipt.mvp).toBeNull();
    expect(receipt.decidedIn).toBeNull();
    expect(shareSummary(receipt)).toBe('The fairest pick · 1 person');
  });
});

describe('revealReel', () => {
  it('spins through the others and lands on the winner, the same way every time', () => {
    const names = ['Sushi Zen', 'Pho Saigon', 'Taco Loco'];
    const reel = revealReel(names, 'Pho Saigon', 'k7x2pqmz');
    expect(reel.at(-1)).toBe('Pho Saigon');
    expect(reel).toHaveLength(10);
    expect(reel.slice(0, -1)).not.toContain('Pho Saigon');
    expect(new Set(reel.slice(0, -1))).toEqual(new Set(['Sushi Zen', 'Taco Loco']));
    expect(revealReel(names, 'Pho Saigon', 'k7x2pqmz')).toEqual(reel);
  });

  it('works with one option, and with more options than the minimum', () => {
    expect(revealReel(['Only'], 'Only', 'x')).toEqual(Array(10).fill('Only'));
    const twelve = Array.from({ length: 12 }, (_, n) => `O${n}`);
    const reel = revealReel(twelve, 'O3', 'seed');
    expect(reel).toHaveLength(12);
    expect(reel.at(-1)).toBe('O3');
  });
});
