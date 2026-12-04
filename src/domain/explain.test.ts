import { describe, expect, it } from 'vitest';

import { DEFAULT_DIETARY_CONFLICTS } from './dietary';
import { decide, type EngineVoter, type Rating } from './engine';
import { countWords, explain, MAX_EXPLANATION_WORDS } from './explain';

// ── Builders ────────────────────────────────────────────────────────────────────

const at = (minute: number) => new Date(Date.UTC(2026, 11, 4, 18, minute));
const idOf = (name: string) => `o-${name.toLowerCase().replace(/\W+/g, '-')}`;

type OptionSpec = string | [name: string, priceTier: number | null, tags?: string[]];
type VoterSpec = {
  votes?: Record<string, Rating>;
  veto?: string;
  maxPrice?: number;
  dietary?: string[];
};

/** Runs the engine on named options and voters and returns the explanation. */
function explainElection(optionSpecs: OptionSpec[], voters: Record<string, VoterSpec> = {}) {
  const options = optionSpecs.map((spec, index) => {
    const [name, priceTier, tags] = typeof spec === 'string' ? [spec, null, []] : spec;
    return { id: idOf(name), name, priceTier, tags: tags ?? [], createdAt: at(index) };
  });
  const engineVoters = Object.entries(voters).map(([name, spec]): EngineVoter => ({
    id: `v-${name.toLowerCase()}`,
    name,
    votes: Object.fromEntries(
      Object.entries(spec.votes ?? {}).map(([option, rating]) => [idOf(option), rating]),
    ),
    vetoOptionId: spec.veto ? idOf(spec.veto) : null,
    maxPrice: spec.maxPrice ?? null,
    dietary: spec.dietary ?? [],
  }));
  const result = decide({
    options,
    voters: engineVoters,
    dietaryConflicts: DEFAULT_DIETARY_CONFLICTS,
  });
  return { result, text: explain(result) };
}

const explanationOf = (...args: Parameters<typeof explainElection>) =>
  explainElection(...args).text;

// ── The seeded "Saturday brunch" ────────────────────────────────────────────────

describe('explain', () => {
  it('explains the brunch decision in plain sentences', () => {
    const text = explanationOf(
      [
        ['Sunny Side Café', 2, ['brunch', 'veg-options', 'gf-options']],
        ['The Waffle Window', 1, ['brunch', 'bakery']],
        ['Harbor Oyster Bar', 4, ['seafood', 'gf-options']],
        ['Bloom Kitchen', 2, ['brunch', 'veg-options', 'vegan-options', 'gf-options']],
      ],
      {
        Priya: {
          maxPrice: 3,
          dietary: ['vegetarian'],
          votes: {
            'Sunny Side Café': 1,
            'The Waffle Window': 1,
            'Harbor Oyster Bar': -1,
            'Bloom Kitchen': 0,
          },
        },
        Jules: {
          maxPrice: 2,
          dietary: ['gluten-free'],
          veto: 'The Waffle Window',
          votes: {
            'Sunny Side Café': 0,
            'The Waffle Window': -1,
            'Harbor Oyster Bar': 1,
            'Bloom Kitchen': 1,
          },
        },
        Theo: {
          votes: {
            'Sunny Side Café': 1,
            'The Waffle Window': 1,
            'Harbor Oyster Bar': 1,
            'Bloom Kitchen': 1,
          },
        },
        Ana: {
          maxPrice: 2,
          votes: {
            'Sunny Side Café': 0,
            'The Waffle Window': 1,
            'Harbor Oyster Bar': 0,
            'Bloom Kitchen': 1,
          },
        },
      },
    );
    expect(text).toBe(
      'Nobody rated Bloom Kitchen or Sunny Side Café 👎, but Bloom Kitchen got more 👍. ' +
        '2 options were ruled out by a veto, budgets and dietary needs. ' +
        'Priya would have preferred Sunny Side Café. ' +
        'Decision: Bloom Kitchen.',
    );
  });

  // ── Why it won: one sentence per rule that separated the top two ───────────────

  describe('why it won', () => {
    it('a better lowest vote', () => {
      expect(
        explanationOf(['Pho', 'Sushi'], {
          Ana: { votes: { Pho: 1, Sushi: 1 } },
          Ben: { votes: { Pho: 1, Sushi: 0 } },
        }),
      ).toBe('Everyone rated Pho 👍, while Sushi got a 😐. Decision: Pho.');
      expect(
        explanationOf(['Pho', 'Sushi'], {
          Ana: { votes: { Pho: 1, Sushi: 1 } },
          Ben: { votes: { Pho: 1, Sushi: -1 } },
        }),
      ).toBe('Everyone rated Pho 👍, while Sushi got a 👎. Decision: Pho.');
      expect(
        explanationOf(['Pho', 'Sushi'], {
          Ana: { votes: { Pho: 0, Sushi: 1 } },
          Ben: { votes: { Pho: 0, Sushi: -1 } },
        }),
      ).toBe(
        'Nobody rated Pho 👎, while Sushi got a 👎. Ana would have preferred Sushi. Decision: Pho.',
      );
    });

    it('the same lowest vote but a better average', () => {
      expect(
        explanationOf(['Pho', 'Sushi'], {
          Ana: { votes: { Pho: 1, Sushi: 0 } },
          Ben: { votes: { Pho: 0, Sushi: 0 } },
        }),
      ).toBe('Nobody rated Pho or Sushi 👎, but Pho got more 👍. Decision: Pho.');
      expect(
        explanationOf(['Pho', 'Sushi'], {
          Ana: { votes: { Pho: 1, Sushi: 1 } },
          Ben: { votes: { Pho: -1, Sushi: -1 } },
          Cy: { votes: { Pho: 1, Sushi: -1 } },
        }),
      ).toBe(
        'Pho and Sushi both got a 👎 from someone, but Pho had the better votes overall. ' +
          'Decision: Pho.',
      );
    });

    it('the same lowest vote and average, but more 👍', () => {
      expect(
        explanationOf(['Pho', 'Sushi'], {
          Ana: { votes: { Pho: 1, Sushi: 1 } },
          Ben: { votes: { Pho: 1, Sushi: 0 } },
          Cy: { votes: { Pho: -1, Sushi: 0 } },
          Dee: { votes: { Pho: -1, Sushi: -1 } },
        }),
      ).toBe(
        'Pho and Sushi both got a 👎 from someone and tied overall, but Pho got more 👍. ' +
          'Cy would have preferred Sushi. Decision: Pho.',
      );
    });

    it('a full tie, settled by list order', () => {
      expect(explanationOf(['Pho', 'Sushi'])).toBe(
        'Pho tied with Sushi on every vote and was added to the list first. Decision: Pho.',
      );
    });

    it('the only option, on the list or left after the limits', () => {
      expect(explanationOf(['Pho'])).toBe('Pho was the only option on the list. Decision: Pho.');
      expect(explanationOf(['Pho', ['Steak', 4]], { Ana: { maxPrice: 2 } })).toBe(
        "Pho was the only option left after everyone's limits. " +
          "Steak was out: over Ana's budget. Decision: Pho.",
      );
    });
  });

  // ── Relaxations, knockouts, compromises ───────────────────────────────────────

  it('says which limits were relaxed, counting budget tiers', () => {
    expect(
      explanationOf([['Ember', 4, ['steakhouse']]], {
        Ana: { dietary: ['vegetarian'], maxPrice: 2, veto: 'Ember' },
      }),
    ).toBe(
      'Ember was the only option on the list. ' +
        "Nothing passed everyone's limits, so dietary limits were set aside, budgets went up " +
        '2 tiers and vetoes were set aside. Decision: Ember.',
    );
    expect(
      explanationOf(
        [
          ['Pho', 3],
          ['Sushi', 4],
        ],
        { Ana: { maxPrice: 2 } },
      ),
    ).toBe(
      "Pho was the only option left after everyone's limits. " +
        "Nothing passed everyone's limits, so budgets went up one tier. " +
        "Sushi was out: over Ana's budget. Decision: Pho.",
    );
  });

  it('names a single knockout and sums up several by rule', () => {
    expect(
      explanationOf(['Pho', ['Sushi', 4, ['seafood']]], {
        Ana: { dietary: ['vegetarian'], maxPrice: 2, veto: 'Sushi' },
      }),
    ).toBe(
      "Pho was the only option left after everyone's limits. " +
        'Sushi was out: vetoed by Ana (and 2 more). Decision: Pho.',
    );
    expect(
      explanationOf(['Pho', 'Sushi', 'Tacos'], {
        Ana: { veto: 'Sushi' },
        Ben: { veto: 'Tacos' },
      }),
    ).toBe(
      "Pho was the only option left after everyone's limits. " +
        '2 options were ruled out by vetoes. Decision: Pho.',
    );
  });

  it('counts the people who gave ground, naming who gave the most', () => {
    expect(
      explanationOf(['Pho', 'Sushi', 'Tacos'], {
        Ana: { votes: { Pho: 0, Sushi: 1, Tacos: 0 } },
        Ben: { votes: { Pho: 0, Sushi: -1, Tacos: 1 } },
        Cy: { votes: { Pho: 1, Sushi: 0, Tacos: -1 } },
      }),
    ).toBe(
      'Nobody rated Pho 👎, while Sushi got a 👎. ' +
        '2 people gave ground, most of all Ana, who preferred Sushi. Decision: Pho.',
    );
  });

  // ── The 70-word limit ─────────────────────────────────────────────────────────

  it('drops sentences that would run past 70 words, never the closing line', () => {
    // Two 59-character names of 30 words each: the closing line alone is 31 words.
    const long = (letter: string) => Array.from({ length: 30 }, () => letter).join(' ');
    const [p, q] = [long('p'), long('q')];
    const { text } = explainElection([p, q], {
      Ana: { votes: { [p]: 1, [q]: 0 } },
      Ben: { votes: { [p]: 0, [q]: 1 } },
      Cy: { votes: { [p]: 1, [q]: 0 } },
    });
    expect(text).not.toContain('Nobody rated'); // the why-it-won sentence is 70+ words here
    expect(text).toBe(`Ben would have preferred ${q}. Decision: ${p}.`);
    expect(countWords(text)).toBeLessThanOrEqual(MAX_EXPLANATION_WORDS);
  });

  it('stays within 70 words and ends with the decision on 300 random elections', () => {
    const random = prng(20261202);
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;
    const words = ['the', 'Golden', 'Dragon', 'Café', 'Bistro', 'of', 'Pizza', 'Grill', 'Bar'];
    const tags = ['pizza', 'bakery', 'bbq', 'seafood', 'steakhouse', 'veg-options', 'halal'];
    const needs = Object.keys(DEFAULT_DIETARY_CONFLICTS);

    for (let run = 0; run < 300; run++) {
      const names = new Set<string>();
      const optionCount = 1 + Math.floor(random() * 12);
      while (names.size < optionCount) {
        let name = `${pick(words)} ${names.size}`;
        while (random() < 0.8 && name.length < 50) name = `${pick(words)} ${name}`;
        names.add(name.slice(0, 60));
      }
      const optionSpecs = [...names].map((name): OptionSpec => [
        name,
        random() < 0.2 ? null : 1 + Math.floor(random() * 4),
        tags.filter(() => random() < 0.2),
      ]);
      const voters: Record<string, VoterSpec> = {};
      const voterCount = Math.floor(random() * 30);
      for (let v = 0; v < voterCount; v++) {
        voters[`${pick(words)} ${v}`] = {
          votes: Object.fromEntries([...names].map((name) => [name, pick([-1, 0, 1] as const)])),
          veto: random() < 0.3 ? pick([...names]) : undefined,
          maxPrice: random() < 0.4 ? 1 + Math.floor(random() * 4) : undefined,
          dietary: needs.filter(() => random() < 0.1),
        };
      }

      const { result, text } = explainElection(optionSpecs, voters);
      expect(countWords(text)).toBeLessThanOrEqual(MAX_EXPLANATION_WORDS);
      expect(text.endsWith(`Decision: ${result.winner.name}.`)).toBe(true);
      expect(text).not.toMatch(/undefined|null|NaN|\[object/);
    }
  });

  it('counts words by whitespace', () => {
    expect(countWords('  Decision:\nPho  Saigon. ')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

/** mulberry32: a tiny seeded PRNG, so the random elections are the same on every run. */
function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
