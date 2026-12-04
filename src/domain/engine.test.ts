import { describe, expect, it } from 'vitest';

import { DEFAULT_DIETARY_CONFLICTS } from './dietary';
import {
  decide,
  ENGINE_VERSION,
  EngineInputError,
  type DietaryConflicts,
  type EngineInput,
  type EngineOption,
  type EngineResult,
  type EngineVoter,
  type Rating,
  passesLimits,
} from './engine';

// ---------------------------------------------------------------------------------------
// Builders: options and votes are named, ids are derived ("Pho" → "o-pho", "Maya" → "v-maya").

const at = (minute: number) => new Date(Date.UTC(2026, 11, 4, 18, minute));
const idOf = (name: string) => `o-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** Options created a minute apart, in list order. */
function options(...specs: Array<string | [string, Partial<EngineOption>]>): EngineOption[] {
  return specs.map((spec, index) => {
    const [name, extra] = typeof spec === 'string' ? [spec, {}] : spec;
    return { id: idOf(name), name, priceTier: null, tags: [], createdAt: at(index), ...extra };
  });
}

type Ballot = {
  /** Keyed by option name. */
  votes?: Record<string, Rating>;
  veto?: string;
  maxPrice?: number;
  dietary?: string[];
  id?: string;
};

function voter(name: string, ballot: Ballot = {}): EngineVoter {
  const { votes = {}, veto, maxPrice, dietary = [], id } = ballot;
  return {
    id: id ?? `v-${name.toLowerCase()}`,
    name,
    votes: Object.fromEntries(Object.entries(votes).map(([option, vote]) => [idOf(option), vote])),
    vetoOptionId: veto ? idOf(veto) : null,
    maxPrice: maxPrice ?? null,
    dietary,
  };
}

function run(
  opts: EngineOption[],
  voters: EngineVoter[],
  dietaryConflicts: DietaryConflicts = DEFAULT_DIETARY_CONFLICTS,
): EngineResult {
  return decide({ options: opts, voters, dietaryConflicts });
}

const names = (items: readonly { name: string }[]) => items.map((item) => item.name);
const ledger = (result: EngineResult) =>
  result.compromises.map(({ voterName, gap }) => `${voterName} ${gap}`);

// ---------------------------------------------------------------------------------------

describe('decide: the requested cases', () => {
  it('1. excludes a vetoed favourite', () => {
    const opts = options('Sushi', 'Pho', 'Tacos');
    const result = run(opts, [
      voter('Maya', { votes: { Sushi: 1, Pho: 0, Tacos: 0 } }),
      voter('Jo', { votes: { Sushi: 1, Pho: 0, Tacos: 0 } }),
      voter('Sam', { votes: { Sushi: 1, Pho: 0, Tacos: 0 }, veto: 'Sushi' }),
    ]);

    expect(result.winner.name).toBe('Pho');
    expect(names(result.ranking)).toEqual(['Pho', 'Tacos']);
    expect(result.eliminated).toEqual([
      {
        optionId: 'o-sushi',
        name: 'Sushi',
        reasons: [{ rule: 'veto', voterId: 'v-sam', text: 'Vetoed by Sam' }],
      },
    ]);
    expect(result.relaxations).toEqual([]);
    // Gaps are measured against survivors only: nobody gave ground on what was left.
    expect(result.compromises).toEqual([]);
  });

  it('2. three 👍 and two 👎 on Sushi lose to all 😐 on Pho', () => {
    const opts = options('Sushi', 'Pho');
    const result = run(opts, [
      voter('Ana', { votes: { Sushi: 1, Pho: 0 } }),
      voter('Ben', { votes: { Sushi: 1, Pho: 0 } }),
      voter('Cy', { votes: { Sushi: 1, Pho: 0 } }),
      voter('Dee', { votes: { Sushi: -1, Pho: 0 } }),
      voter('Eli', { votes: { Sushi: -1, Pho: 0 } }),
    ]);

    expect(result.winner).toEqual({
      optionId: 'o-pho',
      name: 'Pho',
      min: 0,
      mean: 0,
      ups: 0,
      downs: 0,
    });
    // Sushi has the higher mean and more fans, but someone hates it.
    expect(result.runnerUp).toEqual({
      optionId: 'o-sushi',
      name: 'Sushi',
      min: -1,
      mean: 0.2,
      ups: 3,
      downs: 2,
    });
    expect(result.nobodyHatesIt).toBe(true);
    expect(ledger(result)).toEqual(['Ana 1', 'Ben 1', 'Cy 1']);
  });

  it('3. excludes an over-budget option despite the most 👍; unknown prices always pass', () => {
    const opts = options(
      ['Ember Steakhouse', { priceTier: 4 }],
      ['Bistro', { priceTier: 2 }],
      ['Food Truck', { priceTier: null }],
    );
    const result = run(opts, [
      voter('Ana', { votes: { 'Ember Steakhouse': 1, Bistro: 1, 'Food Truck': 0 }, maxPrice: 1 }),
      voter('Ben', { votes: { 'Ember Steakhouse': 1, Bistro: 1, 'Food Truck': 0 } }),
      voter('Cy', { votes: { 'Ember Steakhouse': 1, Bistro: 0, 'Food Truck': 0 }, maxPrice: 4 }),
    ]);

    expect(result.winner.name).toBe('Food Truck');
    expect(result.runnerUp).toBeNull();
    expect(result.eliminated).toEqual([
      {
        optionId: 'o-ember-steakhouse',
        name: 'Ember Steakhouse',
        reasons: [{ rule: 'budget', voterId: 'v-ana', text: "Over Ana's budget" }],
      },
      {
        optionId: 'o-bistro',
        name: 'Bistro',
        reasons: [{ rule: 'budget', voterId: 'v-ana', text: "Over Ana's budget" }],
      },
    ]);
  });

  it('4. a dietary conflict knocks an option out unless it has the unless-tag', () => {
    const opts = options(
      ['Smokehouse', { tags: ['bbq'] }],
      ['Hill Country BBQ', { tags: ['bbq', 'veg-options'] }],
    );
    const result = run(opts, [
      voter('Maya', { votes: { Smokehouse: 1, 'Hill Country BBQ': 0 }, dietary: ['vegetarian'] }),
    ]);

    expect(result.winner.name).toBe('Hill Country BBQ');
    expect(result.eliminated).toEqual([
      {
        optionId: 'o-smokehouse',
        name: 'Smokehouse',
        reasons: [{ rule: 'dietary', voterId: 'v-maya', text: 'No vegetarian options for Maya' }],
      },
    ]);
  });

  it('5. when everything is filtered out, dietary limits are relaxed first and reported', () => {
    const opts = options(
      ['Ember Steakhouse', { tags: ['steakhouse'], priceTier: 2 }],
      ["Nonna's Pizza", { tags: ['pizza'], priceTier: 2 }],
      ['Harbor Oyster Bar', { tags: ['seafood'], priceTier: 4 }],
    );
    const result = run(opts, [
      voter('Maya', { dietary: ['vegetarian'], votes: { 'Ember Steakhouse': 1 } }),
      voter('Jules', { dietary: ['gluten-free'], maxPrice: 3 }),
    ]);

    expect(result.relaxations).toEqual([
      { rule: 'dietary', detail: 'Nothing passed every limit, so dietary limits were set aside.' },
    ]);
    expect(names(result.ranking)).toEqual(['Ember Steakhouse', "Nonna's Pizza"]);
    // Only dietary was set aside: the oyster bar is still over Jules's budget.
    expect(result.eliminated).toEqual([
      {
        optionId: 'o-harbor-oyster-bar',
        name: 'Harbor Oyster Bar',
        reasons: [{ rule: 'budget', voterId: 'v-jules', text: "Over Jules's budget" }],
      },
    ]);
  });

  it('6. budget relaxation raises every budget one tier per pass', () => {
    const opts = options(['Omakase', { priceTier: 4 }], ['Bistro', { priceTier: 3 }]);
    const result = run(opts, [
      voter('Ana', { maxPrice: 1 }),
      voter('Ben', { maxPrice: 3 }),
      voter('Cy'), // no budget: never raised, never listed
    ]);

    expect(result.relaxations).toEqual([
      {
        rule: 'budget',
        detail: 'Nothing passed every limit, so budgets went up one tier: Ana to $$, Ben to $$$$.',
      },
      // Ben is already at $$$$, so only Ana moves. Bistro ($$$) now fits everyone.
      {
        rule: 'budget',
        detail: 'Nothing passed every limit, so budgets went up one tier: Ana to $$$.',
      },
    ]);
    expect(result.winner.name).toBe('Bistro');
    expect(result.eliminated).toEqual([
      {
        optionId: 'o-omakase',
        name: 'Omakase',
        reasons: [{ rule: 'budget', voterId: 'v-ana', text: "Over Ana's budget" }],
      },
    ]);
  });

  it('7. an option nobody voted on is neutral (😐 from everyone)', () => {
    const opts = options('Ramen', 'Pho');
    const result = run(opts, [
      voter('Maya', { votes: { Ramen: 1 } }),
      voter('Sam', { votes: { Ramen: -1 } }),
    ]);

    expect(result.ranking).toEqual([
      { optionId: 'o-pho', name: 'Pho', min: 0, mean: 0, ups: 0, downs: 0 },
      { optionId: 'o-ramen', name: 'Ramen', min: -1, mean: 0, ups: 1, downs: 1 },
    ]);
  });

  it('8. a single voter gets their top pick', () => {
    const opts = options('Sushi', 'Pho', 'Tacos');
    const result = run(opts, [voter('Maya', { votes: { Sushi: 0, Pho: 1, Tacos: -1 } })]);

    expect(names(result.ranking)).toEqual(['Pho', 'Sushi', 'Tacos']);
    expect(result.runnerUp?.name).toBe('Sushi');
    expect(result.compromises).toEqual([]);
  });

  it('9. an exact tie is broken the same way on 100 runs, whatever the input order', () => {
    // A Latin square: every option gets one 👍, one 😐 and one 👎, and all were created at
    // the same moment, so only the option id ("o-pho" < "o-sushi" < "o-tacos") can decide.
    const opts = options(
      ['Tacos', { createdAt: at(0) }],
      ['Pho', { createdAt: at(0) }],
      ['Sushi', { createdAt: at(0) }],
    );
    const voters = [
      voter('Ana', { votes: { Tacos: 1, Pho: 0, Sushi: -1 } }),
      voter('Ben', { votes: { Tacos: -1, Pho: 1, Sushi: 0 } }),
      voter('Cy', { votes: { Tacos: 0, Pho: -1, Sushi: 1 } }),
    ];

    const random = prng(9);
    const outcomes = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const result = run(shuffle(opts, random), shuffle(voters, random));
      outcomes.add(JSON.stringify(result));
    }

    expect(outcomes.size).toBe(1);
    const result = JSON.parse([...outcomes][0] as string) as EngineResult;
    expect(names(result.ranking)).toEqual(['Pho', 'Sushi', 'Tacos']);
    expect(ledger(result)).toEqual(['Cy 2', 'Ana 1']);
  });

  it('10. orders the compromise ledger by gap, then name (then voter id)', () => {
    const opts = options('Winner', 'Xian', 'Yuzu');
    const result = run(opts, [
      voter('Zoe', { votes: { Winner: -1, Xian: -1, Yuzu: 1 } }), // gap 2
      voter('Sam', { id: 'v-sam-2', votes: { Winner: 0, Xian: 1 } }), // gap 1
      voter('Cal', { votes: { Winner: 0, Yuzu: 1 } }), // gap 1
      voter('Dee', { votes: { Winner: 1, Xian: -1, Yuzu: -1 } }), // gap 0: left out
      voter('Ben', { votes: { Winner: -1, Xian: 1, Yuzu: -1 } }), // gap 2
      voter('Sam', { id: 'v-sam-1', votes: { Winner: 0, Xian: 1 } }), // gap 1, same name
      voter('Ana', { votes: { Winner: 0, Xian: 1 } }), // gap 1
      voter('Eve', { votes: { Winner: 1, Xian: -1, Yuzu: -1 } }), // gap 0
      voter('Fay', { votes: { Winner: 1, Xian: -1, Yuzu: -1 } }), // gap 0
    ]);

    expect(result.winner.name).toBe('Winner');
    expect(result.nobodyHatesIt).toBe(false);
    expect(
      result.compromises.map((c) => [c.voterId, c.winnerVote, c.bestVote, c.bestOptionId, c.gap]),
    ).toEqual([
      ['v-ben', -1, 1, 'o-xian', 2],
      ['v-zoe', -1, 1, 'o-yuzu', 2],
      ['v-ana', 0, 1, 'o-xian', 1],
      ['v-cal', 0, 1, 'o-yuzu', 1],
      ['v-sam-1', 0, 1, 'o-xian', 1],
      ['v-sam-2', 0, 1, 'o-xian', 1],
    ]);
  });

  it('11. with zero voters the earliest option wins and the ledger is empty', () => {
    const opts = options(
      ['Tacos', { createdAt: at(5) }],
      ['Pho', { createdAt: at(1) }],
      ['Sushi', { createdAt: at(3) }],
    );
    const result = run(opts, []);

    expect(names(result.ranking)).toEqual(['Pho', 'Sushi', 'Tacos']);
    expect(result.winner).toEqual({
      optionId: 'o-pho',
      name: 'Pho',
      min: 0,
      mean: 0,
      ups: 0,
      downs: 0,
    });
    expect(result.nobodyHatesIt).toBe(true);
    expect(result.compromises).toEqual([]);
    expect(result.eliminated).toEqual([]);
    expect(result.relaxations).toEqual([]);
  });

  it('12. ignores votes and vetoes for option ids that are not options', () => {
    const opts = options('Pho', 'Tacos');
    const result = run(opts, [
      voter('Maya', { votes: { Gone: 1, Pho: 0, Tacos: 0 }, veto: 'Gone' }),
      voter('Sam', { votes: { Gone: -1, Pho: 1, Tacos: 0 } }),
    ]);

    expect(result.winner).toEqual({
      optionId: 'o-pho',
      name: 'Pho',
      min: 0,
      mean: 0.5,
      ups: 1,
      downs: 0,
    });
    expect(result.eliminated).toEqual([]);
    expect(ledger(result)).toEqual([]);
  });
});

describe('decide: hard filter', () => {
  it('records every reason, grouped veto → budget → dietary, one per voter and need', () => {
    const opts = options(
      ['Brisket Barn', { tags: ['bbq'], priceTier: 3 }],
      ['Noodle Bar', { priceTier: 1 }],
    );
    const result = run(opts, [
      voter('Ana', { veto: 'Brisket Barn', maxPrice: 2, dietary: ['vegan', 'vegan', 'halal'] }),
      voter('Ben', { veto: 'Brisket Barn', maxPrice: 3, dietary: ['vegetarian'] }),
      voter('Cy', { maxPrice: 1 }),
    ]);

    expect(result.eliminated).toEqual([
      {
        optionId: 'o-brisket-barn',
        name: 'Brisket Barn',
        reasons: [
          { rule: 'veto', voterId: 'v-ana', text: 'Vetoed by Ana' },
          { rule: 'veto', voterId: 'v-ben', text: 'Vetoed by Ben' },
          { rule: 'budget', voterId: 'v-ana', text: "Over Ana's budget" },
          { rule: 'budget', voterId: 'v-cy', text: "Over Cy's budget" },
          { rule: 'dietary', voterId: 'v-ana', text: 'No vegan options for Ana' },
          { rule: 'dietary', voterId: 'v-ana', text: 'No halal options for Ana' },
          { rule: 'dietary', voterId: 'v-ben', text: 'No vegetarian options for Ben' },
        ],
      },
    ]);
  });

  it('ignores dietary needs the conflict map has no entry for', () => {
    const opts = options(['Shawarma King', { tags: ['bbq', 'kosher'] }]);
    const result = run(opts, [voter('Ana', { dietary: ['kosher', 'constructor', 'toString'] })]);

    expect(result.eliminated).toEqual([]);
    expect(result.winner.name).toBe('Shawarma King');
  });

  it('accepts a custom conflict map, with or without an unless-tag', () => {
    const conflicts: DietaryConflicts = {
      'nut-free': { blocks: ['satay'] },
      'dairy-free': { blocks: ['gelato'], unlessTag: 'sorbet' },
    };
    const opts = options(
      ['Satay House', { tags: ['satay', 'sorbet'] }],
      ['Gelateria', { tags: ['gelato'] }],
      ['Sorbetto', { tags: ['gelato', 'sorbet'] }],
    );
    const result = run(opts, [voter('Kim', { dietary: ['nut-free', 'dairy-free'] })], conflicts);

    expect(result.eliminated.map((e) => [e.name, e.reasons.map((r) => r.text)])).toEqual([
      ['Satay House', ['No nut-free options for Kim']],
      ['Gelateria', ['No dairy-free options for Kim']],
    ]);
    expect(result.winner.name).toBe('Sorbetto');
  });

  it('reads votes by own key only, so an option id like "constructor" is neutral', () => {
    const opts = options(['Constructor', { id: 'constructor' }], ['Pho', { id: 'toString' }]);
    const result = run(opts, [voter('Ana')]);

    expect(result.ranking.map((score) => [score.optionId, score.min])).toEqual([
      ['constructor', 0],
      ['toString', 0],
    ]);
  });
});

describe('decide: relaxation', () => {
  it('relaxes dietary, then budget, then vetoes, rerunning the filter after each step', () => {
    const opts = options(
      ['Ember Steakhouse', { tags: ['steakhouse'], priceTier: 1 }],
      ['Bistro', { priceTier: 3 }],
    );
    const result = run(opts, [
      voter('Maya', { dietary: ['vegetarian'], maxPrice: 2 }),
      voter('Sam', { veto: 'Ember Steakhouse' }),
      voter('Lee', { veto: 'Bistro', votes: { Bistro: 1 } }),
    ]);

    expect(result.relaxations).toEqual([
      { rule: 'dietary', detail: 'Nothing passed every limit, so dietary limits were set aside.' },
      {
        rule: 'budget',
        detail: 'Nothing passed every limit, so budgets went up one tier: Maya to $$$.',
      },
      { rule: 'veto', detail: 'Every option was vetoed, so vetoes were set aside.' },
    ]);
    expect(result.eliminated).toEqual([]);
    expect(names(result.ranking)).toEqual(['Bistro', 'Ember Steakhouse']);
  });

  it('skips rules that knock nothing out: vetoes alone means only vetoes are set aside', () => {
    const opts = options('Pho', 'Tacos');
    const result = run(opts, [
      voter('Ana', { veto: 'Pho', dietary: ['vegan'], maxPrice: 1 }),
      voter('Ben', { veto: 'Tacos', votes: { Tacos: 1 } }),
    ]);

    expect(result.relaxations).toEqual([
      { rule: 'veto', detail: 'Every option was vetoed, so vetoes were set aside.' },
    ]);
    expect(result.winner.name).toBe('Tacos');
  });
});

describe('decide: ranking', () => {
  it('breaks a tie on the lowest vote by mean', () => {
    const opts = options('Pho', 'Sushi');
    const result = run(opts, [
      voter('Ana', { votes: { Pho: 0, Sushi: 1 } }),
      voter('Ben', { votes: { Pho: 0, Sushi: 0 } }),
    ]);
    expect(names(result.ranking)).toEqual(['Sushi', 'Pho']);
  });

  it('then by 👍 count', () => {
    const opts = options('Pho', 'Sushi');
    const result = run(opts, [
      voter('Ana', { votes: { Pho: 1, Sushi: 1 } }),
      voter('Ben', { votes: { Pho: -1, Sushi: 1 } }),
      voter('Cy', { votes: { Pho: 0, Sushi: -1 } }),
      voter('Dee', { votes: { Pho: 0, Sushi: -1 } }),
    ]);
    expect(result.ranking.map((s) => [s.name, s.min, s.mean, s.ups])).toEqual([
      ['Sushi', -1, 0, 2],
      ['Pho', -1, 0, 1],
    ]);
  });

  it('then by the earliest createdAt, whatever the input order', () => {
    const opts = options(['Late', { createdAt: at(9) }], ['Early', { createdAt: at(2) }]);
    expect(run(opts, [voter('Ana')]).winner.name).toBe('Early');
  });
});

describe('decide: output', () => {
  it('stamps the engine version', () => {
    expect(ENGINE_VERSION).toBe('1.0.0');
    expect(run(options('Pho'), []).engineVersion).toBe('1.0.0');
  });

  it('never mutates its input', () => {
    const input = deepFreeze({
      options: options(['Ember Steakhouse', { tags: ['steakhouse'], priceTier: 4 }], 'Pho'),
      voters: [voter('Maya', { veto: 'Pho', dietary: ['vegetarian'], maxPrice: 1 })],
      dietaryConflicts: DEFAULT_DIETARY_CONFLICTS,
    });
    expect(() => decide(input)).not.toThrow();
  });
});

describe('decide: rejects input the contracts should have stopped', () => {
  const valid = (): EngineInput => ({
    options: options(['Pho', { priceTier: 2 }], 'Tacos'),
    voters: [voter('Maya', { votes: { Pho: 1 }, maxPrice: 2 })],
    dietaryConflicts: DEFAULT_DIETARY_CONFLICTS,
  });
  const withOption = (patch: Partial<EngineOption>): EngineInput => {
    const input = valid();
    return { ...input, options: [{ ...(input.options[0] as EngineOption), ...patch }] };
  };
  const withVoter = (patch: Partial<EngineVoter>): EngineInput => {
    const input = valid();
    return { ...input, voters: [{ ...(input.voters[0] as EngineVoter), ...patch }] };
  };

  it.each<[string, EngineInput, string]>([
    ['no options', { ...valid(), options: [] }, 'decide() needs at least one option.'],
    [
      'a duplicate option id',
      { ...valid(), options: options('Pho', 'Pho') },
      'Option id o-pho appears twice.',
    ],
    ['a price tier of 0', withOption({ priceTier: 0 }), 'Pho has price tier 0; use 1–4.'],
    ['a price tier of 5', withOption({ priceTier: 5 }), 'Pho has price tier 5; use 1–4.'],
    ['a fractional price tier', withOption({ priceTier: 1.5 }), 'Pho has price tier 1.5; use 1–4.'],
    [
      'an invalid createdAt',
      withOption({ createdAt: new Date('nope') }),
      'Pho has an invalid createdAt.',
    ],
    ['a max price of 5', withVoter({ maxPrice: 5 }), 'Maya has max price 5; use 1–4.'],
    [
      'a rating of 2',
      withVoter({ votes: { 'o-pho': 2 as Rating } }),
      'Maya rated an option 2; use -1, 0 or 1.',
    ],
  ])('%s', (_label, input, message) => {
    expect(() => decide(input)).toThrow(new EngineInputError(message));
    expect(() => decide(input)).toThrow(EngineInputError);
  });
});

describe('DEFAULT_DIETARY_CONFLICTS', () => {
  it('is the agreed map', () => {
    expect(DEFAULT_DIETARY_CONFLICTS).toEqual({
      vegetarian: { blocks: ['steakhouse', 'bbq', 'seafood'], unlessTag: 'veg-options' },
      vegan: {
        blocks: ['steakhouse', 'bbq', 'seafood', 'dairy-heavy'],
        unlessTag: 'vegan-options',
      },
      'gluten-free': { blocks: ['pizza', 'bakery'], unlessTag: 'gf-options' },
      halal: { blocks: ['bbq'], unlessTag: 'halal' },
    });
  });

  it.each(
    Object.entries(DEFAULT_DIETARY_CONFLICTS as DietaryConflicts).flatMap(
      ([need, { blocks, unlessTag }]) => blocks.map((tag) => [need, tag, unlessTag as string]),
    ),
  )('%s rules out %s unless tagged %s', (need, tag, unlessTag) => {
    const opts = options(
      ['Blocked', { tags: [tag] }],
      ['Caters', { tags: [tag, unlessTag] }],
      'Plain',
    );
    const result = run(opts, [voter('Kim', { dietary: [need] })]);

    expect(names(result.eliminated)).toEqual(['Blocked']);
    expect(names(result.ranking)).toEqual(['Caters', 'Plain']);
  });
});

// ---------------------------------------------------------------------------------------
// Properties over seeded random elections: reproducible, and wider than the cases above.

describe('decide: properties over 300 random elections', () => {
  const random = prng(2026);
  const elections = Array.from({ length: 300 }, () => randomElection(random));

  it('accounts for every option exactly once: ranked or eliminated', () => {
    for (const input of elections) {
      const result = decide(input);
      const seen = [...result.ranking, ...result.eliminated].map((item) => item.optionId);
      expect(seen.toSorted()).toEqual(input.options.map((option) => option.id).toSorted());
      expect(result.winner).toBe(result.ranking[0]);
      expect(result.runnerUp).toBe(result.ranking[1] ?? null);
    }
  });

  it('picks a winner whose lowest vote is the best lowest vote on offer', () => {
    for (const input of elections) {
      const result = decide(input);
      for (const score of result.ranking) expect(score.min).toBeLessThanOrEqual(result.winner.min);
      expect(result.nobodyHatesIt).toBe(result.winner.min >= 0);
    }
  });

  it('picks a unanimous 👍 whenever one survives', () => {
    let checked = 0;
    for (const input of elections) {
      const [loved] = input.options;
      if (!loved || input.voters.length === 0) continue;
      const voters = input.voters.map((v) => ({
        ...v,
        votes: { ...v.votes, [loved.id]: 1 as const },
      }));
      const result = decide({ ...input, voters });
      if (!result.ranking.some((score) => score.optionId === loved.id)) continue;
      expect(result.winner.min).toBe(1);
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('keeps the compromise ledger well formed', () => {
    for (const input of elections) {
      const { compromises, winner } = decide(input);
      for (const [index, entry] of compromises.entries()) {
        expect(entry.gap).toBe(entry.bestVote - entry.winnerVote);
        expect(entry.gap).toBeGreaterThan(0);
        expect(entry.bestOptionId).not.toBe(winner.optionId);
        const next = compromises[index + 1];
        if (next) expect(next.gap).toBeLessThanOrEqual(entry.gap);
      }
    }
  });

  it('gives the same result whatever order options and voters arrive in', () => {
    const shuffleRandom = prng(7);
    for (const input of elections) {
      const result = decide(input);
      const again = decide({
        ...input,
        options: shuffle(input.options, shuffleRandom),
        voters: shuffle(input.voters, shuffleRandom),
      });
      expect(orderFree(again)).toEqual(orderFree(result));
    }
  });

  it('never mutates its input', () => {
    for (const input of elections.slice(0, 50)) {
      expect(() => decide(deepFreeze(structuredClone(input)))).not.toThrow();
    }
  });
});

// ---------------------------------------------------------------------------------------
// Helpers

/** mulberry32: a tiny seeded PRNG, so "random" tests run the same way every time. */
function prng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

function randomElection(random: () => number): EngineInput {
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;
  const tags = ['steakhouse', 'bbq', 'seafood', 'dairy-heavy', 'pizza', 'bakery'];
  const caterTags = ['veg-options', 'vegan-options', 'gf-options', 'halal'];
  const needs = ['vegetarian', 'vegan', 'gluten-free', 'halal', 'kosher'];

  const opts: EngineOption[] = Array.from({ length: 2 + Math.floor(random() * 7) }, (_, i) => ({
    id: `o-${Math.floor(random() * 1e6).toString(36)}-${i}`,
    name: `Option ${i}`,
    priceTier: random() < 0.2 ? null : 1 + Math.floor(random() * 4),
    tags: [...tags, ...caterTags].filter(() => random() < 0.15),
    createdAt: at(Math.floor(random() * 3)), // collisions on purpose, so ids break ties
  }));
  const voters: EngineVoter[] = Array.from({ length: Math.floor(random() * 7) }, (_, i) => ({
    id: `v-${i}`,
    name: pick(['Ana', 'Ben', 'Cy', 'Dee']), // repeated names on purpose
    votes: Object.fromEntries(
      opts.filter(() => random() < 0.8).map((o) => [o.id, pick([-1, 0, 1] as const)]),
    ),
    vetoOptionId: random() < 0.4 ? pick(opts).id : null,
    maxPrice: random() < 0.5 ? null : 1 + Math.floor(random() * 4),
    dietary: needs.filter(() => random() < 0.15),
  }));
  return { options: opts, voters, dietaryConflicts: DEFAULT_DIETARY_CONFLICTS };
}

/** The result minus what legitimately follows input order (reason order, names in details). */
function orderFree(result: EngineResult) {
  return {
    ...result,
    eliminated: result.eliminated
      .map((e) => ({ ...e, reasons: e.reasons.map((r) => JSON.stringify(r)).toSorted() }))
      .toSorted((a, b) => (a.optionId < b.optionId ? -1 : 1)),
    relaxations: result.relaxations.map((relaxation) => relaxation.rule),
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe('passesLimits', () => {
  const steak = { priceTier: 4, tags: ['steakhouse'] };
  const noodles = { priceTier: 1, tags: ['noodles'] };
  const unknown = { priceTier: null, tags: [] };
  const caters = { priceTier: 2, tags: ['steakhouse', 'veg-options'] };

  it('keeps everything when nobody has limits', () => {
    expect(passesLimits([steak, noodles], [], DEFAULT_DIETARY_CONFLICTS)).toEqual([steak, noodles]);
    expect(
      passesLimits([steak], [{ maxPrice: null, dietary: [] }], DEFAULT_DIETARY_CONFLICTS),
    ).toEqual([steak]);
  });

  it("drops options over any one voter's budget, and never drops an unknown price", () => {
    const voters = [
      { maxPrice: 3, dietary: [] },
      { maxPrice: 1, dietary: [] },
    ];
    expect(passesLimits([steak, noodles, unknown], voters, DEFAULT_DIETARY_CONFLICTS)).toEqual([
      noodles,
      unknown,
    ]);
  });

  it('drops options that clash with a dietary need unless they cater for it', () => {
    const vegetarian = [{ maxPrice: null, dietary: ['vegetarian'] }];
    expect(passesLimits([steak, caters, noodles], vegetarian, DEFAULT_DIETARY_CONFLICTS)).toEqual([
      caters,
      noodles,
    ]);
  });

  it('ignores needs the conflict map does not know, and keeps the objects it was given', () => {
    const [kept] = passesLimits([steak], [{ maxPrice: null, dietary: ['keto'] }], {});
    expect(kept).toBe(steak);
  });
});
