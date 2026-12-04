import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DbHandle } from '@/lib/db';
import { generateToken, hashToken } from '@/lib/tokens';

import { SEED_HOST_TOKEN, SEED_SLUGS, seedDatabase } from './db/seed';
import { openTestDb } from './db/test-db';
import { getDashboard } from './dashboard';
import { getDecisionView, getResultView } from './decisions';

let handle: DbHandle;
beforeAll(async () => {
  handle = await openTestDb();
  await seedDatabase(handle.db);
});
afterAll(() => handle.close());

describe('seed', () => {
  it('creates the three demo decisions and can be re-run', async () => {
    const again = await seedDatabase(handle.db);
    expect(again).toEqual([
      { slug: 'friday27', title: 'Friday dinner', status: 'open', voters: 2 },
      { slug: 'thursday', title: 'Team lunch Thursday', status: 'open', voters: 0 },
      { slug: 'brunch42', title: 'Saturday brunch', status: 'decided', voters: 4 },
    ]);
    expect(await handle.db.decision.count()).toBe(3);
  });
});

describe('getDecisionView', () => {
  it('returns the public view with options in host order and voters by time', async () => {
    const view = await getDecisionView(handle.db, 'friday27');
    expect(view).toMatchObject({
      slug: 'friday27',
      title: 'Friday dinner',
      category: 'food',
      status: 'open',
      voters: [
        { displayName: 'Maya', submitted: true, ballot: null },
        { displayName: 'Sam', submitted: true, ballot: null },
      ],
      result: null,
      viewer: { isHost: false, ballot: null },
    });
    expect(view?.options.map((option) => option.name)).toEqual([
      'Pho Saigon',
      'Taco Loco',
      'Ember Steakhouse',
      'Green Bowl',
      'Sakura Ramen',
    ]);
  });

  it('accepts a retyped slug in capitals and returns null for unknown ones', async () => {
    expect((await getDecisionView(handle.db, 'FRIDAY27'))?.slug).toBe('friday27');
    expect(await getDecisionView(handle.db, 'zzzzzzzz')).toBeNull();
    expect(await getDecisionView(handle.db, 'not a slug')).toBeNull();
  });

  it('never includes a token hash, for any decision', async () => {
    const hashes = [
      ...(await handle.db.decision.findMany({ select: { hostTokenHash: true } })).map(
        (row) => row.hostTokenHash,
      ),
      ...(await handle.db.voter.findMany({ select: { voterTokenHash: true } })).map(
        (row) => row.voterTokenHash,
      ),
    ];
    expect(hashes).toHaveLength(3 + 6);

    for (const slug of SEED_SLUGS) {
      const views = [await getDecisionView(handle.db, slug), await getResultView(handle.db, slug)];
      const json = JSON.stringify(views);
      expect(json).not.toMatch(/hash|token/i);
      for (const hash of hashes) expect(json).not.toContain(hash);
    }
  });
});

describe('getResultView', () => {
  it("renders the seed's engine result with options filled in", async () => {
    const result = await getResultView(handle.db, 'brunch42');
    expect(result).toMatchObject({
      slug: 'brunch42',
      voterCount: 4,
      winner: { name: 'Bloom Kitchen', priceTier: 2 },
      runnerUp: { name: 'Sunny Side Café' },
      nobodyHatesIt: true,
      relaxations: [],
      explanationSource: 'template',
      engineVersion: '1.0.0',
      explanation:
        'Nobody rated Bloom Kitchen or Sunny Side Café 👎, but Bloom Kitchen got more 👍. ' +
        '2 options were ruled out by a veto, budgets and dietary needs. ' +
        'Priya would have preferred Sunny Side Café. Decision: Bloom Kitchen.',
    });
    expect(result?.ranking.map(({ option, min, ups }) => [option.name, min, ups])).toEqual([
      ['Bloom Kitchen', 0, 3],
      ['Sunny Side Café', 0, 2],
    ]);
    expect(
      result?.eliminated.map(({ option, reasons }) => [option.name, reasons.map((r) => r.text)]),
    ).toEqual([
      ['The Waffle Window', ['Vetoed by Jules', 'No gluten-free options for Jules']],
      [
        'Harbor Oyster Bar',
        [
          "Over Priya's budget",
          "Over Jules's budget",
          "Over Ana's budget",
          'No vegetarian options for Priya',
        ],
      ],
    ]);
    expect(result?.compromises).toMatchObject([
      {
        voterName: 'Priya',
        winnerVote: 0,
        bestVote: 1,
        gap: 1,
        bestOption: { name: 'Sunny Side Café' },
      },
    ]);
  });

  it("shows everyone's votes once decided, but never their limits or notes", async () => {
    const view = await getDecisionView(handle.db, 'brunch42');
    const priya = view?.voters.find((voter) => voter.displayName === 'Priya');
    expect(priya?.ballot?.votes).toEqual(
      Object.fromEntries(
        (view?.options ?? []).map((option) => [
          option.id,
          {
            'Sunny Side Café': 1,
            'The Waffle Window': 1,
            'Harbor Oyster Bar': -1,
            'Bloom Kitchen': 0,
          }[option.name],
        ]),
      ),
    );
    const json = JSON.stringify(view);
    expect(json).not.toContain('outdoor seating'); // Priya's note
    expect(json).not.toMatch(/"(maxPrice|dietary|note)":/);
  });

  it('is null while a decision is open', async () => {
    expect(await getResultView(handle.db, 'friday27')).toBeNull();
    expect(await getResultView(handle.db, 'zzzzzzzz')).toBeNull();
  });
});

describe('the seed host’s dashboard', () => {
  const seedHost = () => [{ slug: null, hash: hashToken(SEED_HOST_TOKEN) }];

  it("lists the host's decisions, open first, with share activity", async () => {
    const { decisions } = await getDashboard(handle.db, seedHost());
    expect(decisions.map((decision) => decision.slug)).toEqual([
      'thursday',
      'friday27',
      'brunch42',
    ]);
    expect(decisions.find((decision) => decision.slug === 'brunch42')).toMatchObject({
      optionCount: 4,
      activity: { receiptViewed: 6, receiptShared: 2, receiptDownloaded: 1, startOwnClicked: 1 },
    });
    expect(decisions.find((decision) => decision.slug === 'brunch42')?.voters).toHaveLength(4);
    expect(decisions.find((decision) => decision.slug === 'thursday')).toMatchObject({
      voters: [],
      activity: { receiptViewed: 0, receiptShared: 0, receiptDownloaded: 0, startOwnClicked: 0 },
    });
  });

  it('shows nothing to anyone else', async () => {
    const stranger = [{ slug: null, hash: hashToken(generateToken()) }];
    expect((await getDashboard(handle.db, stranger)).decisions).toEqual([]);
    expect((await getDashboard(handle.db, [])).decisions).toEqual([]);
  });
});
