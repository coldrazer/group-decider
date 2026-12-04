import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { POST as ballotRoute } from '@/app/api/decisions/[slug]/ballot/route';
import { POST as decideRoute } from '@/app/api/decisions/[slug]/decide/route';
import { POST as eventsRoute } from '@/app/api/decisions/[slug]/events/route';
import { POST as optionsRoute } from '@/app/api/decisions/[slug]/options/route';
import { GET as decisionRoute } from '@/app/api/decisions/[slug]/route';
import { POST as createRoute } from '@/app/api/decisions/route';
import {
  ApiError,
  CreateDecisionInput,
  DecisionView,
  LIMITS,
  type SubmitBallotInput,
} from '@/contracts';
import { closeDb, setDbHandle, type DbHandle } from '@/lib/db';
import { isTokenShaped } from '@/lib/tokens';

import { openTestDb } from './db/test-db';
import { MAX_BODY_BYTES } from './http';
import { createDecision } from './writes';

/**
 * Integration tests for the JSON API: the real route handlers, the real write side and
 * a real Postgres, nothing mocked. By default that's a fresh in-memory embedded
 * Postgres; with TEST_DATABASE_URL set it's a Postgres 16 test database (ARCHITECTURE.md
 * → Quality gates).
 */

const databaseUrl = process.env.TEST_DATABASE_URL?.trim() || 'memory:';
let handle: DbHandle;

beforeAll(async () => {
  handle = await openTestDb();
  vi.stubEnv('DATABASE_URL', databaseUrl);
  setDbHandle(databaseUrl, handle); // the handlers' getDb() now returns the test database
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});

// ── A tiny browser: a cookie jar plus a log of every response ───────────────────

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) => Promise<Response>;

type Reply = { status: number; body: unknown; text: string; setCookies: string[] };

/** Every response any browser received, for the leak checks at the end. */
const transcript: { browser: Browser; reply: Reply }[] = [];
const browsers: Browser[] = [];

class Browser {
  readonly cookies = new Map<string, string>();
  /** `track: false` for a browser given someone else's cookie on purpose. */
  constructor(
    readonly name: string,
    { track = true } = {},
  ) {
    if (track) browsers.push(this);
  }

  async send(
    handler: Handler,
    method: 'GET' | 'POST',
    path: string,
    { slug = '', body, raw, headers = {} }: SendOptions = {},
  ): Promise<Reply> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const request = new NextRequest(`https://decide.test${path}`, {
      method,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      headers: {
        ...(method === 'POST' && { 'content-type': 'application/json' }),
        ...(cookie && { cookie }),
        ...headers,
      },
    });
    const response = await handler(request, { params: Promise.resolve({ slug }) });

    const setCookies = response.headers.getSetCookie();
    for (const header of setCookies) {
      const [pair = ''] = header.split(';');
      const [name = '', value = ''] = pair.split('=');
      this.cookies.set(name, value);
    }
    const text = await response.text();
    const reply = {
      status: response.status,
      body: text ? JSON.parse(text) : null,
      text,
      setCookies,
    };
    transcript.push({ browser: this, reply });
    return reply;
  }
}
type SendOptions = {
  slug?: string;
  body?: unknown;
  raw?: string;
  headers?: Record<string, string>;
};

const api = {
  create: (browser: Browser, body: CreateDecisionInput | unknown) =>
    browser.send(createRoute as Handler, 'POST', '/api/decisions', { body }),
  get: (browser: Browser, slug: string) =>
    browser.send(decisionRoute as Handler, 'GET', `/api/decisions/${slug}`, { slug }),
  addOption: (browser: Browser, slug: string, body: unknown) =>
    browser.send(optionsRoute as Handler, 'POST', `/api/decisions/${slug}/options`, {
      slug,
      body,
    }),
  ballot: (browser: Browser, slug: string, body: SubmitBallotInput | unknown) =>
    browser.send(ballotRoute as Handler, 'POST', `/api/decisions/${slug}/ballot`, { slug, body }),
  decide: (browser: Browser, slug: string) =>
    browser.send(decideRoute as Handler, 'POST', `/api/decisions/${slug}/decide`, { slug }),
  event: (browser: Browser, slug: string, body: unknown) =>
    browser.send(eventsRoute as Handler, 'POST', `/api/decisions/${slug}/events`, { slug, body }),
};

const view = (reply: Reply) => DecisionView.parse(reply.body);
const HEX64 = /^[0-9a-f]{64}$/;

/** Every object key anywhere in a JSON value. */
const keysOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(keysOf)
    : value && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)])
      : [];
const error = (reply: Reply) => ApiError.parse(reply.body).error;

// ── Fixtures ────────────────────────────────────────────────────────────────────

const fridayDinner = {
  title: 'Friday dinner',
  category: 'food',
  context: 'Table for 4 at 7:30',
  options: [
    { name: 'Pho Saigon', priceTier: 1, tags: ['vietnamese', 'gf-options'] },
    { name: 'Pizza Place', priceTier: 2, tags: ['pizza', 'gf-options'] },
    { name: 'Ember Steakhouse', priceTier: 4, tags: ['steakhouse'] },
    { name: 'Green Bowl', priceTier: 2, tags: ['salads', 'veg-options'] },
  ],
} satisfies CreateDecisionInput;

/** A new decision hosted by a new browser, with option ids by name. */
async function newDecision(input: CreateDecisionInput = fridayDinner) {
  const host = new Browser('host');
  const reply = await api.create(host, input);
  expect(reply.status).toBe(201);
  const decision = view(reply);
  const id = (name: string) => {
    const option = decision.options.find((candidate) => candidate.name === name);
    if (!option) throw new Error(`No option ${name}`);
    return option.id;
  };
  return { host, slug: decision.slug, decision, id };
}

/** Maya, Sam and Jules vote on Friday dinner; Pho Saigon should win. */
async function threeBallots(slug: string, id: (name: string) => string) {
  const maya = new Browser('maya');
  const sam = new Browser('sam');
  const jules = new Browser('jules');
  const replies = [
    await api.ballot(maya, slug, {
      name: 'Maya',
      votes: {
        [id('Pho Saigon')]: 1,
        [id('Pizza Place')]: 1,
        [id('Ember Steakhouse')]: -1,
        [id('Green Bowl')]: 1,
      },
      maxPrice: 2,
      dietary: ['vegetarian'],
      note: 'Need to leave by 9',
    }),
    await api.ballot(sam, slug, {
      name: 'Sam',
      votes: {
        [id('Pho Saigon')]: 0,
        [id('Pizza Place')]: 1,
        [id('Ember Steakhouse')]: 1,
        [id('Green Bowl')]: -1,
      },
      vetoOptionId: id('Green Bowl'),
    }),
    await api.ballot(jules, slug, {
      name: 'Jules',
      votes: {
        [id('Pho Saigon')]: 1,
        [id('Pizza Place')]: -1,
        [id('Ember Steakhouse')]: 1,
        [id('Green Bowl')]: 1,
      },
      dietary: ['gluten-free'],
    }),
  ];
  for (const reply of replies) expect(reply.status).toBe(201);
  return { maya, sam, jules };
}

const countRows = async (slug: string) => {
  const where = { decision: { slug } };
  return {
    results: await handle.db.result.count({ where }),
    decided: await handle.db.event.count({ where: { ...where, kind: 'decided' } }),
  };
};

// ── The core loop ───────────────────────────────────────────────────────────────

describe('create → ballot ×3 → decide → GET', () => {
  it('runs the whole loop and shows the frozen result to everyone', async () => {
    const { host, slug, decision, id } = await newDecision();
    expect(decision).toMatchObject({
      title: 'Friday dinner',
      status: 'open',
      voters: [],
      result: null,
      viewer: { isHost: true, ballot: null },
    });
    expect(decision.options.map(({ name, position }) => [name, position])).toEqual([
      ['Pho Saigon', 0],
      ['Pizza Place', 1],
      ['Ember Steakhouse', 2],
      ['Green Bowl', 3],
    ]);

    await threeBallots(slug, id);

    const decided = await api.decide(host, slug);
    expect(decided.status).toBe(200);
    expect(view(decided)).toMatchObject({ status: 'decided', viewer: { isHost: true } });

    const stranger = new Browser('stranger');
    const shown = view(await api.get(stranger, slug));
    expect(shown.status).toBe('decided');
    expect(shown.decidedAt).not.toBeNull();
    expect(shown.viewer).toEqual({ isHost: false, ballot: null });
    expect(shown.result).toMatchObject({
      voterCount: 3,
      winner: { name: 'Pho Saigon' },
      runnerUp: { name: 'Pizza Place' },
      nobodyHatesIt: true,
      relaxations: [],
      compromises: [{ voterName: 'Sam', winnerVote: 0, bestVote: 1, gap: 1 }],
      explanationSource: 'template',
      engineVersion: '1.0.0',
      explanation:
        'Nobody rated Pho Saigon 👎, while Pizza Place got a 👎. ' +
        '2 options were ruled out by a veto, a budget and a dietary need. ' +
        'Sam would have preferred Pizza Place. Decision: Pho Saigon.',
    });
    expect(
      shown.result?.eliminated.map(({ option, reasons }) => [
        option.name,
        reasons.map((reason) => reason.text),
      ]),
    ).toEqual([
      ['Ember Steakhouse', ["Over Maya's budget", 'No vegetarian options for Maya']],
      ['Green Bowl', ['Vetoed by Sam']],
    ]);
    // Votes are public now; budgets, dietary needs and notes never are.
    expect(shown.voters.map((voter) => voter.ballot?.votes[id('Pho Saigon')])).toEqual([1, 0, 1]);
    expect(shown.voters[1]?.ballot?.vetoOptionId).toBe(id('Green Bowl'));
    expect(keysOf(shown)).not.toContain('maxPrice');
    expect(keysOf(shown)).not.toContain('dietary');
    expect(keysOf(shown)).not.toContain('note');
    expect(JSON.stringify(shown)).not.toContain('leave by 9');

    expect(
      await handle.db.event.findMany({
        where: { decision: { slug } },
        select: { kind: true },
        orderBy: { createdAt: 'asc' },
      }),
    ).toEqual(
      ['decision_created', 'vote_submitted', 'vote_submitted', 'vote_submitted', 'decided'].map(
        (kind) => ({ kind }),
      ),
    );
  });

  it('hides votes until the decision is made', async () => {
    const { host, slug, id } = await newDecision();
    const { maya, sam } = await threeBallots(slug, id);

    for (const browser of [new Browser('stranger'), host, sam]) {
      const shown = view(await api.get(browser, slug));
      expect(shown.firstVoteAt).not.toBeNull();
      expect(
        shown.voters.map(({ displayName, submitted, ballot }) => [displayName, submitted, ballot]),
      ).toEqual([
        ['Maya', true, null],
        ['Sam', true, null],
        ['Jules', true, null],
      ]);
      expect(shown.result).toBeNull();
    }

    // A voter sees their own ballot, and only theirs.
    const own = view(await api.get(maya, slug)).viewer;
    expect(own).toMatchObject({
      isHost: false,
      ballot: {
        displayName: 'Maya',
        maxPrice: 2,
        dietary: ['vegetarian'],
        note: 'Need to leave by 9',
      },
    });
    const samsView = (await api.get(sam, slug)).text;
    expect(samsView).not.toContain('Need to leave by 9');
    expect(samsView).not.toContain('"vegetarian"');
  });
});

// ── Ballots ─────────────────────────────────────────────────────────────────────

describe('POST /ballot', () => {
  it('replaces every vote when a ballot is resubmitted', async () => {
    const { slug, id } = await newDecision();
    const maya = new Browser('maya');
    const first = await api.ballot(maya, slug, {
      name: 'Maya',
      votes: { [id('Pho Saigon')]: 1, [id('Pizza Place')]: 1, [id('Green Bowl')]: 0 },
      maxPrice: 2,
      dietary: ['vegetarian'],
    });
    expect(first.status).toBe(201);
    const token = maya.cookies.get(`gd_voter_${slug}`);
    expect(isTokenShaped(token)).toBe(true);

    const again = await api.ballot(maya, slug, {
      name: 'Maya R.',
      votes: { [id('Pho Saigon')]: -1 },
    });
    expect(again.status).toBe(200);
    expect(maya.cookies.get(`gd_voter_${slug}`)).toBe(token); // same voter, same cookie

    const voters = await handle.db.voter.findMany({
      where: { decision: { slug } },
      select: { displayName: true, maxPrice: true, dietary: true, votes: true },
    });
    expect(voters).toHaveLength(1);
    expect(voters[0]).toMatchObject({ displayName: 'Maya R.', maxPrice: null, dietary: [] });
    expect(voters[0]?.votes.map(({ optionId, value }) => [optionId, value])).toEqual([
      [id('Pho Saigon'), -1],
    ]);
    expect(view(again).viewer.ballot?.votes).toEqual({ [id('Pho Saigon')]: -1 });
  });

  it('replaces the first veto with the second, and drops it when cleared', async () => {
    const { slug, id } = await newDecision();
    const sam = new Browser('sam');
    const ballot = (vetoOptionId: string | null) =>
      api.ballot(sam, slug, { name: 'Sam', votes: {}, vetoOptionId });
    const vetoes = () =>
      handle.db.veto.findMany({
        where: { voter: { decision: { slug } } },
        select: { optionId: true },
      });

    await ballot(id('Green Bowl'));
    expect(await vetoes()).toEqual([{ optionId: id('Green Bowl') }]);
    await ballot(id('Ember Steakhouse'));
    expect(await vetoes()).toEqual([{ optionId: id('Ember Steakhouse') }]);
    await ballot(null);
    expect(await vetoes()).toEqual([]);
  });

  it("refuses options from another decision, so votes can't leak across", async () => {
    const { slug } = await newDecision();
    const other = await newDecision();
    const reply = await api.ballot(new Browser('mallory'), slug, {
      name: 'Mallory',
      votes: { [other.id('Pho Saigon')]: 1 },
    });
    expect(reply.status).toBe(400);
    expect(error(reply).code).toBe('unknown_option');
    const veto = await api.ballot(new Browser('mallory'), slug, {
      name: 'Mallory',
      votes: {},
      vetoOptionId: other.id('Green Bowl'),
    });
    expect(error(veto).code).toBe('unknown_option');
    expect(await handle.db.voter.count({ where: { decision: { slug } } })).toBe(0);
  });

  it(`takes at most ${LIMITS.maxVoters} voters, while existing voters can still change`, async () => {
    const { slug } = await newDecision();
    const voters = Array.from({ length: LIMITS.maxVoters }, (_, n) => new Browser(`voter ${n}`));
    for (const [n, voter] of voters.entries()) {
      expect((await api.ballot(voter, slug, { name: `Voter ${n}`, votes: {} })).status).toBe(201);
    }
    const late = await api.ballot(new Browser('late'), slug, { name: 'Late', votes: {} });
    expect(late.status).toBe(409);
    expect(error(late).code).toBe('too_many_voters');
    expect((await api.ballot(voters[0] as Browser, slug, { name: 'Zero', votes: {} })).status).toBe(
      200,
    );
  });

  it('is refused with 409 once the decision is made', async () => {
    const { host, slug, id } = await newDecision();
    const { maya } = await threeBallots(slug, id);
    await api.decide(host, slug);

    const change = await api.ballot(maya, slug, { name: 'Maya', votes: {} });
    expect(change.status).toBe(409);
    expect(error(change).code).toBe('decision_closed');
    const late = await api.ballot(new Browser('late'), slug, { name: 'Late', votes: {} });
    expect(late.status).toBe(409);
    expect(late.setCookies).toEqual([]); // no voter is created, so no cookie
  });
});

// ── Decide ──────────────────────────────────────────────────────────────────────

describe('POST /decide', () => {
  it('needs the host cookie: 403 for voters and strangers', async () => {
    const { slug, id } = await newDecision();
    const { maya } = await threeBallots(slug, id);
    for (const browser of [maya, new Browser('stranger')]) {
      const reply = await api.decide(browser, slug);
      expect(reply.status).toBe(403);
      expect(error(reply)).toEqual({
        code: 'forbidden',
        message: 'Only the host of this decision can decide it.',
      });
    }
    // Another decision's host cookie doesn't count either.
    const elsewhere = await newDecision();
    const borrowed = new Browser('borrowed', { track: false });
    borrowed.cookies.set(
      `gd_host_${slug}`,
      elsewhere.host.cookies.get(`gd_host_${elsewhere.slug}`) ?? '',
    );
    expect((await api.decide(borrowed, slug)).status).toBe(403);

    expect(view(await api.get(maya, slug)).status).toBe('open');
    expect(await countRows(slug)).toEqual({ results: 0, decided: 0 });
  });

  it('20 concurrent calls make exactly one result, and all return the same winner', async () => {
    const { host, slug, id } = await newDecision();
    await threeBallots(slug, id);

    const replies = await Promise.all(Array.from({ length: 20 }, () => api.decide(host, slug)));

    expect(replies.map((reply) => reply.status)).toEqual(Array(20).fill(200));
    const winners = new Set(replies.map((reply) => view(reply).result?.winner.id));
    expect([...winners]).toEqual([id('Pho Saigon')]);
    const decidedAt = new Set(replies.map((reply) => view(reply).decidedAt));
    expect(decidedAt.size).toBe(1);
    expect(await countRows(slug)).toEqual({ results: 1, decided: 1 });
  });

  it('is idempotent afterwards, and works with no voters at all', async () => {
    const { host, slug } = await newDecision();
    const first = view(await api.decide(host, slug));
    expect(first.result).toMatchObject({
      voterCount: 0,
      winner: { name: 'Pho Saigon' }, // nobody voted: the first option on the list
      explanation:
        'Pho Saigon tied with Pizza Place on every vote and was added to the list first. ' +
        'Decision: Pho Saigon.',
    });
    expect(view(await api.decide(host, slug))).toEqual(first);
    expect(await countRows(slug)).toEqual({ results: 1, decided: 1 });
  });
});

// ── Options ─────────────────────────────────────────────────────────────────────

describe('POST /options', () => {
  it('lets the host or an existing voter add one, nobody else', async () => {
    const { host, slug, id } = await newDecision();
    const { maya } = await threeBallots(slug, id);

    const byHost = await api.addOption(host, slug, { name: 'Taco Loco', priceTier: 1 });
    expect(byHost.status).toBe(201);
    const byVoter = await api.addOption(maya, slug, { name: 'Curry Leaf', tags: ['halal'] });
    expect(byVoter.status).toBe(201);
    expect(
      view(byVoter)
        .options.map(({ name, addedBy, position }) => [name, addedBy, position])
        .slice(-2),
    ).toEqual([
      ['Taco Loco', 'host', 4],
      ['Curry Leaf', 'voter', 5],
    ]);
    const added = await handle.db.option.findFirst({
      where: { name: 'Curry Leaf', decision: { slug } },
      select: { addedByVoter: { select: { displayName: true } } },
    });
    expect(added?.addedByVoter?.displayName).toBe('Maya');

    const stranger = await api.addOption(new Browser('stranger'), slug, { name: 'Sushi' });
    expect(stranger.status).toBe(403);
    expect(error(stranger).code).toBe('forbidden');
  });

  it('rejects duplicate names, ignoring case and spacing', async () => {
    const { host, slug } = await newDecision();
    const reply = await api.addOption(host, slug, { name: '  pho   SAIGON ' });
    expect(reply.status).toBe(409);
    expect(error(reply)).toEqual({
      code: 'duplicate_option',
      message: '"Pho Saigon" is already on the list.',
    });
  });

  it(`stops at ${LIMITS.maxOptions} options`, async () => {
    const options = Array.from({ length: LIMITS.maxOptions - 1 }, (_, n) => ({
      name: `Spot ${n}`,
    }));
    const { host, slug } = await newDecision({ ...fridayDinner, options });
    expect((await api.addOption(host, slug, { name: 'Twelfth' })).status).toBe(201);
    const thirteenth = await api.addOption(host, slug, { name: 'Thirteenth' });
    expect(thirteenth.status).toBe(409);
    expect(error(thirteenth).code).toBe('too_many_options');
  });

  it('is refused with 409 once the decision is made', async () => {
    const { host, slug } = await newDecision();
    await api.decide(host, slug);
    const reply = await api.addOption(host, slug, { name: 'Too late' });
    expect(reply.status).toBe(409);
    expect(error(reply).code).toBe('decision_closed');
  });
});

// ── Create ──────────────────────────────────────────────────────────────────────

describe('POST /api/decisions', () => {
  it('sets an httpOnly, Secure, SameSite=Lax host cookie for this decision only', async () => {
    const { host, slug } = await newDecision();
    const [setCookie] =
      transcript.findLast((entry) => entry.browser === host)?.reply.setCookies ?? [];
    expect(setCookie).toMatch(new RegExp(`^gd_host_${slug}=[A-Za-z0-9_-]{43};`));
    expect(setCookie).toMatch(/; HttpOnly/i);
    expect(setCookie).toMatch(/; Secure/i);
    expect(setCookie).toMatch(/; SameSite=Lax/i);
    // Plus the anonymous browser id, with the same protections.
    const browserCookie = transcript
      .findLast((entry) => entry.browser === host)
      ?.reply.setCookies.find((header) => header.startsWith('gd_browser='));
    expect(browserCookie).toMatch(/^gd_browser=[A-Za-z0-9_-]{43};/);
    for (const flag of [/; HttpOnly/i, /; Secure/i, /; SameSite=Lax/i]) {
      expect(browserCookie).toMatch(flag);
    }
    expect(setCookie).toMatch(/; Path=\//i);

    const row = await handle.db.decision.findUnique({
      where: { slug },
      select: { hostTokenHash: true, events: { select: { kind: true, meta: true } } },
    });
    expect(row?.hostTokenHash).toMatch(/^[0-9a-f]{64}$/);
    // The creating browser's anonymous id, hashed (src/server/browser-id.ts).
    expect(row?.events).toEqual([
      { kind: 'decision_created', meta: { options: 4, browser: expect.stringMatching(HEX64) } },
    ]);
  });

  it('retries with a fresh slug if one is taken', async () => {
    const { slug: taken } = await newDecision();
    const slugs = [taken, 'fresh2ug'];
    const { slug } = await createDecision(handle.db, CreateDecisionInput.parse(fridayDinner), {
      newSlug: () => slugs.shift() as string,
    });
    expect(slug).toBe('fresh2ug');
    expect(slugs).toEqual([]);
  });
});

// ── Events ──────────────────────────────────────────────────────────────────────

describe('POST /events', () => {
  it('logs the five browser events and nothing else, each with the hashed browser id', async () => {
    const { slug } = await newDecision();
    const visitor = new Browser('visitor');
    for (const body of [
      { kind: 'ballot_opened' },
      { kind: 'receipt_viewed' },
      { kind: 'receipt_shared', channel: 'native_share' },
      { kind: 'receipt_downloaded' },
      { kind: 'start_own_clicked' },
    ]) {
      const reply = await api.event(visitor, slug, body);
      expect(reply.status).toBe(204);
      expect(reply.text).toBe('');
    }
    for (const kind of ['decided', 'vote_submitted', 'decision_created', 'page_view']) {
      const reply = await api.event(visitor, slug, { kind });
      expect(reply.status).toBe(400);
      expect(error(reply).code).toBe('invalid_input');
    }
    const events = await handle.db.event.findMany({
      where: { decision: { slug }, kind: { not: 'decision_created' } },
      select: { kind: true, meta: true },
      orderBy: { createdAt: 'asc' },
    });
    // One id for this browser, issued by its first request, stored only as a hash.
    const id = visitor.cookies.get('gd_browser');
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const browser = events[0]?.meta && (events[0].meta as { browser?: string }).browser;
    expect(browser).toMatch(HEX64);
    expect(JSON.stringify(events)).not.toContain(id);
    expect(events).toEqual([
      { kind: 'ballot_opened', meta: { browser } },
      { kind: 'receipt_viewed', meta: { browser } },
      { kind: 'receipt_shared', meta: { channel: 'native_share', browser } },
      { kind: 'receipt_downloaded', meta: { browser } },
      { kind: 'start_own_clicked', meta: { browser } },
    ]);
  });
});

// ── Typed errors ────────────────────────────────────────────────────────────────

describe('errors are typed JSON', () => {
  it('404 for unknown and malformed slugs, on every endpoint', async () => {
    const someone = new Browser('someone');
    for (const slug of ['zzzzzzzz', 'not-a-slug', 'FRIDAY']) {
      for (const reply of [
        await api.get(someone, slug),
        await api.ballot(someone, slug, { name: 'Sam', votes: {} }),
        await api.decide(someone, slug),
        await api.addOption(someone, slug, { name: 'Pho' }),
        await api.event(someone, slug, { kind: 'receipt_viewed' }),
      ]) {
        expect(reply.status).toBe(404);
        expect(error(reply)).toEqual({
          code: 'not_found',
          message: 'There is no decision at this link.',
        });
      }
    }
  });

  it('accepts a slug retyped in capitals', async () => {
    const { slug } = await newDecision();
    expect(view(await api.get(new Browser('someone'), slug.toUpperCase())).slug).toBe(slug);
  });

  it('400 for bad JSON or input, with the failing fields', async () => {
    const someone = new Browser('someone');
    const badJson = await someone.send(createRoute as Handler, 'POST', '/api/decisions', {
      raw: '{"title": ',
    });
    expect(badJson.status).toBe(400);
    expect(error(badJson).code).toBe('invalid_json');

    const invalid = await api.create(someone, { ...fridayDinner, options: [{ name: 'Solo' }] });
    expect(invalid.status).toBe(400);
    expect(error(invalid)).toEqual({
      code: 'invalid_input',
      message: 'options: Add at least 2 options',
      issues: [{ path: 'options', message: 'Add at least 2 options' }],
    });

    const extra = await api.create(someone, { ...fridayDinner, hostTokenHash: 'a'.repeat(64) });
    expect(error(extra).code).toBe('invalid_input');
    expect(await handle.db.decision.count({ where: { hostTokenHash: 'a'.repeat(64) } })).toBe(0);
  });

  it('415 without a JSON content type, 413 for oversized bodies', async () => {
    const someone = new Browser('someone');
    const form = await someone.send(createRoute as Handler, 'POST', '/api/decisions', {
      raw: 'title=Friday',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(form.status).toBe(415);
    expect(error(form).code).toBe('unsupported_media_type');

    const huge = await api.create(someone, {
      ...fridayDinner,
      context: 'x'.repeat(MAX_BODY_BYTES),
    });
    expect(huge.status).toBe(413);
    expect(error(huge).code).toBe('payload_too_large');
  });
});

// ── Nothing secret ever leaves ──────────────────────────────────────────────────

describe('secrets', () => {
  it("no response carries a token hash, and no browser is ever sent another's token", async () => {
    expect(transcript.length).toBeGreaterThan(100);
    const hashes = [
      ...(await handle.db.decision.findMany({ select: { hostTokenHash: true } })).map(
        (row) => row.hostTokenHash,
      ),
      ...(await handle.db.voter.findMany({ select: { voterTokenHash: true } })).map(
        (row) => row.voterTokenHash,
      ),
    ];
    const tokensOf = (browser: Browser) => new Set(browser.cookies.values());
    const allTokens = browsers.flatMap((browser) => [...tokensOf(browser)]);
    expect(hashes.length).toBeGreaterThan(50);
    expect(allTokens.length).toBeGreaterThan(50);

    for (const { browser, reply } of transcript) {
      // Bodies never contain any token or hash, not even the caller's own.
      expect(keysOf(reply.body).filter((key) => /hash|token/i.test(key))).toEqual([]);
      for (const secret of [...hashes, ...allTokens]) expect(reply.text).not.toContain(secret);
      // Cookies only ever carry the caller's own token.
      const others = browsers
        .filter((other) => other !== browser)
        .flatMap((other) => [...tokensOf(other)]);
      for (const header of reply.setCookies) {
        const token = header.split(';')[0]?.split('=')[1] ?? '';
        expect(tokensOf(browser).has(token)).toBe(true);
        expect(others).not.toContain(token);
      }
    }
  });
});
