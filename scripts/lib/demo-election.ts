import {
  DIETARY,
  type CreateDecisionInput,
  type Dietary,
  type Rating,
  type SubmitBallotInput,
} from '@/contracts';

/**
 * The data behind `npm run demo:seed` and `npm run demo:simulate`, kept apart from the
 * HTTP so it can be tested: the demo election run through the engine, and the random
 * ballots checked against the same contracts the API enforces.
 */

type DemoOption = { name: string; priceTier: number; tags: string[] };
type DemoVoter = {
  name: string;
  /** Ratings in DEMO_DECISION.options order: Sushi Zen, Pho Saigon, Taco Loco, Prime Steakhouse. */
  ratings: [Rating, Rating, Rating, Rating];
  veto?: string;
  maxPrice?: number;
  dietary?: Dietary[];
};

export const DEMO_DECISION = {
  title: 'Friday dinner',
  category: 'food',
  context: 'Downtown, ~7pm',
  options: [
    { name: 'Sushi Zen', priceTier: 2, tags: ['japanese', 'seafood', 'veg-options'] },
    { name: 'Pho Saigon', priceTier: 1, tags: ['vietnamese', 'veg-options', 'gf-options'] },
    { name: 'Taco Loco', priceTier: 1, tags: ['mexican', 'veg-options'] },
    { name: 'Prime Steakhouse', priceTier: 4, tags: ['steakhouse'] },
  ],
} satisfies CreateDecisionInput & { options: DemoOption[] };

/**
 * Sushi Zen gets three 👍 and two 👎, Pho Saigon only 😐 and 👍. Alex vetoes the
 * steakhouse and Jordan won't spend past $$. The best-liked option loses to the one
 * nobody minds: Pho Saigon beats Sushi Zen.
 */
export const DEMO_VOTERS: DemoVoter[] = [
  { name: 'Alex', ratings: [1, 0, 1, 1], veto: 'Prime Steakhouse' },
  { name: 'Jordan', ratings: [-1, 1, 0, 0], maxPrice: 2 },
  { name: 'Sam', ratings: [1, 1, -1, 1], dietary: ['vegetarian'] },
  { name: 'Riley', ratings: [-1, 0, 1, 0] },
  { name: 'Casey', ratings: [1, 1, 0, -1] },
];

/** The demo voters as ballot bodies, given the ids the server assigned to the options. */
export function demoBallots(optionIds: Record<string, string>): SubmitBallotInput[] {
  const id = (name: string) => optionIds[name] as string;
  return DEMO_VOTERS.map((voter) => ({
    name: voter.name,
    votes: Object.fromEntries(
      DEMO_DECISION.options.map((option, index) => [
        id(option.name),
        voter.ratings[index] as Rating,
      ]),
    ),
    vetoOptionId: voter.veto ? id(voter.veto) : null,
    maxPrice: voter.maxPrice ?? null,
    dietary: voter.dietary ?? [],
  }));
}

// ── Random ballots ──────────────────────────────────────────────────────────────

const NAMES = [
  'Maya',
  'Theo',
  'Priya',
  'Jules',
  'Ana',
  'Ben',
  'Mina',
  'Omar',
  'Lena',
  'Kai',
  'Nora',
  'Luca',
  'Zoe',
  'Ravi',
  'Isla',
  'Marco',
  'Tess',
  'Hugo',
  'Yuki',
  'Dana',
  'Noor',
  'Felix',
  'Ines',
  'Tariq',
  'Elise',
  'Joaquin',
  'Wren',
  'Anil',
  'Cleo',
  'Dev',
];
const NOTES = [
  'Need to leave by 9.',
  'Happy with anything quiet enough to talk.',
  'Parking nearby would be great.',
  'Bringing a stroller.',
];

/** mulberry32: a tiny seeded PRNG, so `--seed 7` always simulates the same crowd. */
export function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SimOption = { id: string; name: string };

/**
 * `count` plausible ballots for these options: most people rate most things (mostly 👍
 * or 😐, sometimes 👎), a few skip some, about a third veto something they rated 👎,
 * and some set a budget, a dietary need or a note. Names avoid `takenNames`.
 */
export function randomBallots(
  options: readonly SimOption[],
  count: number,
  { seed = Date.now(), takenNames = [] }: { seed?: number; takenNames?: readonly string[] } = {},
): SubmitBallotInput[] {
  const random = prng(seed);
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;

  const taken = new Set(takenNames.map((name) => name.toLowerCase()));
  const pool = NAMES.filter((name) => !taken.has(name.toLowerCase()))
    .map((name) => ({ name, order: random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ name }) => name);

  return Array.from({ length: count }, (_, index): SubmitBallotInput => {
    const name = pool[index] ?? `${pick(NAMES)} ${index + 1}`;

    const votes: Record<string, Rating> = {};
    for (const option of options) {
      if (random() < 0.15) continue; // didn't get to it: counts as 😐
      const roll = random();
      votes[option.id] = roll < 0.45 ? 1 : roll < 0.8 ? 0 : -1;
    }
    const disliked = options.filter((option) => votes[option.id] === -1);
    const vetoOptionId = random() < 0.33 && disliked.length > 0 ? pick(disliked).id : null;

    return {
      name,
      votes,
      vetoOptionId,
      maxPrice: random() < 0.3 ? pick([2, 2, 3, 3, 4]) : null,
      dietary: random() < 0.25 ? [pick(DIETARY)] : [],
      note: random() < 0.1 ? pick(NOTES) : undefined,
    };
  });
}
