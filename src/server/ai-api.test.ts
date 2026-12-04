import { NextRequest } from 'next/server';
import { z } from 'zod';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST as autoDecideRoute } from '@/app/api/auto-decide/route';
import { POST as ballotRoute } from '@/app/api/decisions/[slug]/ballot/route';
import { POST as decideRoute } from '@/app/api/decisions/[slug]/decide/route';
import { POST as optionsRoute } from '@/app/api/decisions/[slug]/options/route';
import { GET as decisionRoute } from '@/app/api/decisions/[slug]/route';
import { POST as suggestRoute } from '@/app/api/decisions/[slug]/suggest/route';
import { POST as createRoute } from '@/app/api/decisions/route';
import { POST as draftSuggestRoute } from '@/app/api/suggest/route';
import { DecisionView, SuggestionsView, type SubmitBallotInput } from '@/contracts';
import { DEFAULT_DIETARY_CONFLICTS } from '@/domain/dietary';
import { passesLimits } from '@/domain/engine';
import { withInferredTags } from '@/domain/suggest';
import { closeDb, getDb, setDbHandle, type DbHandle } from '@/lib/db';
import { defined } from '@/lib/defined';

import { autoDecideOverdue } from './auto-decide';
import { openTestDb } from './db/test-db';
import { explainResult, verdictsSettled } from './verdict';

/**
 * AI end to end through the real route handlers and a real Postgres, with only the
 * network faked: ✨ Suggest (limits, quotas, fallbacks), the verdict after Decide
 * (outside the transaction, never changes the winner), and auto-decide.
 */

const databaseUrl = process.env.TEST_DATABASE_URL?.trim() || 'memory:';
let handle: DbHandle;

beforeAll(async () => {
  handle = await openTestDb();
  vi.stubEnv('DATABASE_URL', databaseUrl);
  setDbHandle(databaseUrl, handle);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});

/** POST /api/auto-decide's report, as far as these tests read it. */
const AutoDecideReport = z.object({ decided: z.array(z.string()) });

// ── A fake model on a fake network ──────────────────────────────────────────────

/** What the adapter sends the model, as far as these tests read it. */
type Ask = {
  task: 'suggest_options' | 'write_verdict';
  winner?: string;
  topCompromiser?: { name: string } | null;
} & Record<string, unknown>;
let modelCalls: Ask[] = [];
let model: (ask: Ask) => string | Response | Promise<string | Response> = () => '[]';

const text = (value: string) =>
  Response.json({
    content: [{ type: 'text', text: value }],
    usage: { input_tokens: 10, output_tokens: 5 },
  });

beforeEach(() => {
  modelCalls = [];
  model = () => '[]';
  vi.stubGlobal('fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    if (!String(input).startsWith('https://api.anthropic.com/v1/messages')) {
      throw new Error(`unexpected network call to ${String(input)}`);
    }
    const body = JSON.parse(String(init.body)) as { messages: { content: string }[] };
    const ask = JSON.parse(defined(body.messages[0], 'a user message').content) as Ask;
    modelCalls.push(ask);
    const answer = await model(ask);
    return typeof answer === 'string' ? text(answer) : answer;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.stubEnv('DATABASE_URL', databaseUrl);
});

/** AI on, through the Anthropic provider (the fake network above answers it). */
const aiOn = () => {
  vi.stubEnv('AI_PROVIDER', 'anthropic');
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test-key');
};

// ── A tiny browser ──────────────────────────────────────────────────────────────

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) => Promise<Response>;
type Reply = { status: number; body: unknown };

class Browser {
  readonly cookies = new Map<string, string>();
  private ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

  async send(
    handler: Handler,
    method: 'GET' | 'POST',
    path: string,
    {
      slug = '',
      body,
      headers = {},
    }: { slug?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await handler(
      new NextRequest(`https://decide.test${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          ...(method === 'POST' && { 'content-type': 'application/json' }),
          'x-forwarded-for': this.ip,
          ...(cookie && { cookie }),
          ...headers,
        },
      }),
      { params: Promise.resolve({ slug }) },
    );
    for (const header of response.headers.getSetCookie()) {
      const [name = '', value = ''] = (header.split(';')[0] ?? '').split('=');
      this.cookies.set(name, value);
    }
    const raw = await response.text();
    return { status: response.status, body: raw ? JSON.parse(raw) : null };
  }

  create = (body: unknown) => this.send(createRoute as Handler, 'POST', '/api/decisions', { body });
  get = (slug: string) =>
    this.send(decisionRoute as Handler, 'GET', `/api/decisions/${slug}`, { slug });
  ballot = (slug: string, body: SubmitBallotInput | unknown) =>
    this.send(ballotRoute as Handler, 'POST', `/api/decisions/${slug}/ballot`, { slug, body });
  decide = (slug: string) =>
    this.send(decideRoute as Handler, 'POST', `/api/decisions/${slug}/decide`, { slug });
  addOption = (slug: string, body: unknown) =>
    this.send(optionsRoute as Handler, 'POST', `/api/decisions/${slug}/options`, { slug, body });
  suggest = (slug: string) =>
    this.send(suggestRoute as Handler, 'POST', `/api/decisions/${slug}/suggest`, { slug });
  draftSuggest = (body: unknown) =>
    this.send(draftSuggestRoute as Handler, 'POST', '/api/suggest', { body });
}

// ── Fixtures ────────────────────────────────────────────────────────────────────

const dinner = (extra: Record<string, unknown> = {}) => ({
  title: 'Friday dinner',
  category: 'food',
  context: null,
  options: [
    { name: 'Pho Saigon', priceTier: 1, tags: ['vietnamese', 'veg-options'] },
    { name: 'Sushi Zen', priceTier: 2, tags: ['japanese', 'seafood', 'veg-options'] },
    { name: 'Prime Steakhouse', priceTier: 4, tags: ['steakhouse'] },
  ],
  ...extra,
});

/** A decision with a host and the given voters; returns the slug and the browsers. */
async function setupDecision(
  voters: {
    name: string;
    maxPrice?: number;
    dietary?: string[];
    ratings?: number[];
    veto?: number;
  }[] = [],
  decision: Record<string, unknown> = dinner(),
) {
  const host = new Browser();
  const created = await host.create(decision);
  expect(created.status).toBe(201);
  const slug = DecisionView.parse(created.body).slug;
  const options = DecisionView.parse(created.body).options;
  const browsers: Browser[] = [];
  for (const voter of voters) {
    const browser = new Browser();
    const ballot = await browser.ballot(slug, {
      name: voter.name,
      votes: Object.fromEntries(options.map((option, i) => [option.id, voter.ratings?.[i] ?? 0])),
      vetoOptionId: voter.veto === undefined ? null : options[voter.veto]?.id,
      maxPrice: voter.maxPrice ?? null,
      dietary: voter.dietary ?? [],
    });
    expect(ballot.status).toBe(201);
    browsers.push(browser);
  }
  return { host, slug, voters: browsers, options };
}

const suggestion = (name: string, priceTier = 2, tags: string[] = [], why = 'Easy to share.') => ({
  name,
  priceTier,
  tags,
  why,
});
const FIVE = [
  suggestion('Ramen spot', 2, ['japanese']),
  suggestion('Taco place', 1, ['mexican']),
  suggestion('Thai kitchen', 2, ['thai', 'veg-options']),
  suggestion('Steak night', 4, ['dinner']), // the name says steakhouse; the tag doesn't
  suggestion('Pho Saigon', 1, ['vietnamese']), // already on the list
];

const counters = async (slug: string) =>
  getDb().decision.findUniqueOrThrow({
    where: { slug },
    select: { aiSuggestCalls: true, aiVerdictCalls: true },
  });

/** A verdict that follows the rules, built from the facts the model was sent. */
const goodVerdict = (ask: Ask) => {
  const thanks = ask.topCompromiser
    ? `Thank you, ${ask.topCompromiser.name}, for giving ground. `
    : '';
  return `Nobody groaned at ${ask.winner}, and that's the whole trick. ${thanks}Decision: ${ask.winner}.`;
};

// ── ✨ Suggest ──────────────────────────────────────────────────────────────────

describe('POST /api/decisions/[slug]/suggest', () => {
  it('with AI off gives 4 category defaults, free, and never repeats an option on the list', async () => {
    const { host, slug } = await setupDecision([], dinner());
    const reply = await host.suggest(slug);
    expect(reply.status).toBe(200);
    const body = SuggestionsView.parse(reply.body);
    expect(body.source).toBe('defaults');
    expect(body.suggestions).toHaveLength(4);
    expect(body.suggestions.every((s) => s.why === null)).toBe(true);
    expect(modelCalls).toEqual([]);
    expect(await counters(slug)).toMatchObject({ aiSuggestCalls: 0 });
  });

  it('is for the host or someone who has voted; a stranger gets 403, a decided decision 409', async () => {
    const { host, slug, voters } = await setupDecision([{ name: 'Maya' }]);
    expect((await new Browser().suggest(slug)).status).toBe(403);
    expect((await voters[0]?.suggest(slug))?.status).toBe(200);
    expect((await host.suggest('zzzzzzzz')).status).toBe(404);
    await host.decide(slug);
    expect((await host.suggest(slug)).status).toBe(409);
  });

  it("never breaks a voter's limits or repeats a name, whatever the model says", async () => {
    aiOn();
    model = () => JSON.stringify(FIVE);
    const { host, slug } = await setupDecision([
      { name: 'Maya', maxPrice: 2, dietary: ['vegetarian'] },
      { name: 'Sam', dietary: ['gluten-free'] },
    ]);
    const reply = await host.suggest(slug);
    const body = SuggestionsView.parse(reply.body);
    expect(body.source).toBe('ai');
    expect(body.suggestions.map((s) => s.name)).toEqual([
      'Ramen spot',
      'Taco place',
      'Thai kitchen',
    ]);

    // The same check Decide would apply (the engine's own filter) finds nothing to drop.
    const limits = [
      { maxPrice: 2, dietary: ['vegetarian'] },
      { maxPrice: null, dietary: ['gluten-free'] },
    ];
    const candidates = body.suggestions.map((s) => ({
      priceTier: s.priceTier,
      tags: withInferredTags(s.name, s.tags),
    }));
    expect(passesLimits(candidates, limits, DEFAULT_DIETARY_CONFLICTS)).toHaveLength(
      candidates.length,
    );

    // The model heard the group's tightest limits and what is already on the list, no names.
    expect(modelCalls[0]).toMatchObject({
      task: 'suggest_options',
      groupLimits: { maxPriceTier: 2, dietaryNeeds: ['gluten-free', 'vegetarian'] },
      alreadyOnTheList: ['Pho Saigon', 'Sushi Zen', 'Prime Steakhouse'],
    });
    expect(JSON.stringify(modelCalls)).not.toMatch(/Maya|Sam/);
  });

  it('falls back to the defaults, still within the limits, when the model answers badly', async () => {
    aiOn();
    model = () => 'I would suggest ramen!';
    const { host, slug } = await setupDecision([
      { name: 'Maya', maxPrice: 1, dietary: ['vegetarian'] },
    ]);
    const body = SuggestionsView.parse((await host.suggest(slug)).body);
    expect(body.source).toBe('defaults');
    expect(body.suggestions.length).toBeGreaterThan(0);
    expect(body.suggestions.every((s) => s.priceTier <= 1)).toBe(true);
    expect(body.suggestions.some((s) => s.tags.includes('steakhouse'))).toBe(false);
  });

  it('falls back when the provider is down', async () => {
    aiOn();
    model = () => Response.json({}, { status: 500 });
    const { host, slug } = await setupDecision();
    const body = SuggestionsView.parse((await host.suggest(slug)).body);
    expect(body.source).toBe('defaults');
    expect(body.suggestions).toHaveLength(4);
  });

  it('allows 5 AI calls per decision, even tapped 8 times at once, then serves the defaults', async () => {
    aiOn();
    model = () => JSON.stringify(FIVE);
    const { host, slug } = await setupDecision();
    const replies = await Promise.all(Array.from({ length: 8 }, () => host.suggest(slug)));
    const sources = replies.map((reply) => SuggestionsView.parse(reply.body).source);
    expect(sources.filter((source) => source === 'ai')).toHaveLength(5);
    expect(sources.filter((source) => source === 'defaults')).toHaveLength(3);
    expect(modelCalls).toHaveLength(5);
    expect(await counters(slug)).toMatchObject({ aiSuggestCalls: 5 });

    // A different decision has its own five.
    const other = await setupDecision();
    expect(SuggestionsView.parse((await other.host.suggest(other.slug)).body).source).toBe('ai');
  });

  it('stores a tapped chip as added by the agent, for the host and for a voter', async () => {
    const { host, slug, voters } = await setupDecision([{ name: 'Maya' }]);
    const chip = { name: 'Ramen spot', priceTier: 2, tags: ['japanese'], suggested: true };
    expect((await host.addOption(slug, chip)).status).toBe(201);
    const byVoter = await voters[0]?.addOption(slug, { ...chip, name: 'Taco place', tags: [] });
    expect(byVoter?.status).toBe(201);
    const view = DecisionView.parse((await host.get(slug)).body);
    expect(view.options.filter((o) => o.addedBy === 'agent').map((o) => o.name)).toEqual([
      'Ramen spot',
      'Taco place',
    ]);
    // A hand-typed option is still the host's.
    await host.addOption(slug, { name: 'Dumpling house' });
    const after = DecisionView.parse((await host.get(slug)).body);
    expect(after.options.find((o) => o.name === 'Dumpling house')?.addedBy).toBe('host');
  });

  it('on create, a suggested option is stored as the agent’s', async () => {
    const host = new Browser();
    const created = await host.create(
      dinner({ options: [{ name: 'Ramen spot', suggested: true }, { name: 'Pho Saigon' }] }),
    );
    expect(DecisionView.parse(created.body).options.map((o) => o.addedBy)).toEqual([
      'agent',
      'host',
    ]);
  });

  it('the database refuses a counter past its quota', async () => {
    const { slug } = await setupDecision();
    await expect(
      getDb().decision.update({ where: { slug }, data: { aiSuggestCalls: 6 } }),
    ).rejects.toThrow();
    await expect(
      getDb().decision.update({ where: { slug }, data: { aiVerdictCalls: 2 } }),
    ).rejects.toThrow();
  });
});

describe('POST /api/suggest (from /new)', () => {
  const draft = {
    title: 'Team lunch',
    category: 'food',
    context: 'Downtown',
    existing: ['Taco place'],
  };

  it('with AI off gives defaults without the option already typed', async () => {
    const reply = await new Browser().draftSuggest(draft);
    const body = SuggestionsView.parse(reply.body);
    expect(body.source).toBe('defaults');
    expect(body.suggestions.map((s) => s.name)).not.toContain('Taco place');
  });

  it('validates the body', async () => {
    expect((await new Browser().draftSuggest({ category: 'food' })).status).toBe(400);
    expect((await new Browser().draftSuggest({ ...draft, title: ' ' })).status).toBe(400);
  });

  it('uses the model, but only 10 times per caller in 10 minutes; then the free defaults', async () => {
    aiOn();
    vi.stubEnv('RATE_LIMIT_SCALE', '1');
    model = () => JSON.stringify(FIVE);
    const browser = new Browser();
    const sources: string[] = [];
    for (let i = 0; i < 12; i++) {
      sources.push(SuggestionsView.parse((await browser.draftSuggest(draft)).body).source);
    }
    expect(sources.filter((source) => source === 'ai')).toHaveLength(10);
    expect(sources.slice(10)).toEqual(['defaults', 'defaults']);
    expect(modelCalls).toHaveLength(10);
    // Someone else is unaffected.
    expect(SuggestionsView.parse((await new Browser().draftSuggest(draft)).body).source).toBe('ai');
  });
});

// ── The verdict ─────────────────────────────────────────────────────────────────

describe('the AI verdict after Decide', () => {
  const ballots = [
    { name: 'Alex', ratings: [0, 1, 1], veto: 2 },
    { name: 'Jordan', ratings: [1, -1, 0], maxPrice: 2 },
    { name: 'Sam', ratings: [1, 1, -1] },
  ];

  it('with AI off the template stays, nothing is called and nothing is spent', async () => {
    const { host, slug } = await setupDecision(ballots);
    const decided = DecisionView.parse((await host.decide(slug)).body);
    await verdictsSettled();
    expect(decided.result?.explanationSource).toBe('template');
    expect(modelCalls).toEqual([]);
    expect(await counters(slug)).toMatchObject({ aiVerdictCalls: 0 });
  });

  it('Decide returns the template at once; the AI text lands afterwards and the winner is untouched', async () => {
    aiOn();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    model = async (ask) => {
      await gate;
      return goodVerdict(ask);
    };
    const { host, slug } = await setupDecision(ballots);

    const decided = DecisionView.parse((await host.decide(slug)).body);
    // The model hasn't answered yet, and the decision is already decided with the template.
    expect(decided.status).toBe('decided');
    expect(decided.result?.explanationSource).toBe('template');
    const template = decided.result?.explanation;

    release();
    await verdictsSettled();
    const later = DecisionView.parse((await host.get(slug)).body);
    expect(later.result?.explanationSource).toBe('agent');
    expect(later.result?.explanation).not.toBe(template);
    expect(later.result?.explanation).toMatch(/Decision: Pho Saigon\.$/);
    expect(later.result?.winner).toEqual(decided.result?.winner);
    expect(later.result?.ranking).toEqual(decided.result?.ranking);
    expect(later.result?.compromises).toEqual(decided.result?.compromises);

    // The model was told the facts by name, never raw ballots or limits.
    expect(modelCalls).toHaveLength(1);
    expect(modelCalls[0]).toMatchObject({ task: 'write_verdict', winner: 'Pho Saigon' });
    expect(JSON.stringify(modelCalls[0])).not.toMatch(/maxPrice|dietary|note/);
  });

  it('discards a verdict that names the wrong winner and keeps the template', async () => {
    aiOn();
    model = () => 'Sushi Zen all the way, folks. Decision: Sushi Zen.';
    const { host, slug } = await setupDecision(ballots);
    const before = DecisionView.parse((await host.decide(slug)).body);
    await verdictsSettled();
    const after = DecisionView.parse((await host.get(slug)).body);
    expect(after.result?.explanationSource).toBe('template');
    expect(after.result?.explanation).toBe(before.result?.explanation);
    expect(after.result?.winner.name).toBe('Pho Saigon');
  });

  it('survives a provider that is down: Decide still works, the template stays', async () => {
    aiOn();
    model = () => Response.json({}, { status: 503 });
    const { host, slug } = await setupDecision(ballots);
    expect((await host.decide(slug)).status).toBe(200);
    await verdictsSettled();
    const after = DecisionView.parse((await host.get(slug)).body);
    expect(after.status).toBe('decided');
    expect(after.result?.explanationSource).toBe('template');
  });

  it('asks once per decision: a repeated or concurrent Decide does not ask again', async () => {
    aiOn();
    model = (ask) => goodVerdict(ask);
    const { host, slug } = await setupDecision(ballots);
    await Promise.all(Array.from({ length: 6 }, () => host.decide(slug)));
    await host.decide(slug);
    await verdictsSettled();
    expect(modelCalls).toHaveLength(1);
    expect(await counters(slug)).toMatchObject({ aiVerdictCalls: 1 });
    // Even asked directly, the spent quota means no second call.
    const { id } = await getDb().decision.findUniqueOrThrow({
      where: { slug },
      select: { id: true },
    });
    expect(await explainResult(getDb(), id)).toBe('skipped');
    expect(modelCalls).toHaveLength(1);
  });

  it('never overwrites text that is already the agent’s', async () => {
    aiOn();
    model = (ask) => goodVerdict(ask);
    const { host, slug } = await setupDecision(ballots);
    await host.decide(slug);
    await verdictsSettled();
    const { id } = await getDb().decision.findUniqueOrThrow({
      where: { slug },
      select: { id: true },
    });
    await getDb().decision.update({ where: { id }, data: { aiVerdictCalls: 0 } });
    expect(await explainResult(getDb(), id, { write: async () => 'Decision: Pho Saigon.' })).toBe(
      'skipped',
    );
    const view = DecisionView.parse((await host.get(slug)).body);
    expect(view.result?.explanation).toMatch(/whole trick/);
  });
});

// ── auto-decide ─────────────────────────────────────────────────────────────────

describe('auto-decide', () => {
  const future = () => new Date(Date.now() + 60 * 60_000).toISOString();
  /**
   * An overdue decision: made with a deadline an hour out (the API refuses one already past),
   * then the clock "moves on" by setting the deadline an hour back in the database.
   */
  const overdueDecision = async (...args: Parameters<typeof setupDecision>) => {
    const made = await setupDecision(args[0], { ...dinner(), ...args[1], deadlineAt: future() });
    await getDb().decision.update({
      where: { slug: made.slug },
      data: { deadlineAt: new Date(Date.now() - 60 * 60_000) },
    });
    return made;
  };
  const ballots = [
    { name: 'Alex', ratings: [0, 1, 1], veto: 2 },
    { name: 'Jordan', ratings: [1, -1, 0], maxPrice: 2 },
  ];

  const status = async (slug: string) =>
    (await getDb().decision.findUniqueOrThrow({ where: { slug }, select: { status: true } }))
      .status;

  it('decides overdue decisions with ballots, leaves the rest, and a second run does nothing', async () => {
    const overdue = await overdueDecision(ballots);
    const early = await setupDecision(ballots, dinner({ deadlineAt: future() }));
    const noDeadline = await setupDecision(ballots);
    const empty = await overdueDecision([]);

    const first = await autoDecideOverdue(getDb());
    expect(first.decided).toContain(overdue.slug);
    expect(first.waiting).toContain(empty.slug);
    expect(first.failed).toEqual([]);
    expect(await status(overdue.slug)).toBe('decided');
    expect(await status(early.slug)).toBe('open');
    expect(await status(noDeadline.slug)).toBe('open');
    expect(await status(empty.slug)).toBe('open'); // nobody voted: nothing to weigh

    const second = await autoDecideOverdue(getDb());
    expect(second.decided).toEqual([]);
    expect(second.waiting).toContain(empty.slug); // still waiting, still harmless
    const results = await getDb().result.count({ where: { decision: { slug: overdue.slug } } });
    expect(results).toBe(1);
    const decidedEvents = await getDb().event.count({
      where: { kind: 'decided', decision: { slug: overdue.slug } },
    });
    expect(decidedEvents).toBe(1);
  });

  it('is the same code as the Decide button: identical result for identical ballots', async () => {
    const viaApi = await setupDecision(ballots, dinner({ deadlineAt: future() }));
    const viaTimer = await overdueDecision(ballots);
    const manual = DecisionView.parse((await viaApi.host.decide(viaApi.slug)).body).result;
    await autoDecideOverdue(getDb());
    const automatic = DecisionView.parse((await viaTimer.host.get(viaTimer.slug)).body).result;

    const shape = (result: typeof manual) => ({
      winner: result?.winner.name,
      runnerUp: result?.runnerUp?.name,
      ranking: result?.ranking.map((r) => [r.option.name, r.min, r.mean, r.ups, r.downs]),
      eliminated: result?.eliminated.map((e) => [e.option.name, e.reasons.map((r) => r.text)]),
      compromises: result?.compromises.map((c) => [c.voterName, c.gap]),
      explanation: result?.explanation,
      source: result?.explanationSource,
      engine: result?.engineVersion,
    });
    expect(shape(automatic)).toEqual(shape(manual));
  });

  it('five overlapping runs decide each decision exactly once', async () => {
    const one = await overdueDecision(ballots);
    const reports = await Promise.all(Array.from({ length: 5 }, () => autoDecideOverdue(getDb())));
    expect(
      reports.flatMap((report) => report.decided).filter((slug) => slug === one.slug),
    ).toHaveLength(1);
    expect(reports.flatMap((report) => report.failed)).toEqual([]);
    expect(await getDb().result.count({ where: { decision: { slug: one.slug } } })).toBe(1);
  });

  it('leaves a decision the host decided in the meantime alone', async () => {
    const one = await overdueDecision(ballots);
    const first = await one.host.decide(one.slug);
    const winner = DecisionView.parse(first.body).result?.winner.name;
    const report = await autoDecideOverdue(getDb());
    expect(report.decided).not.toContain(one.slug);
    expect(DecisionView.parse((await one.host.get(one.slug)).body).result?.winner.name).toBe(
      winner,
    );
  });

  it('writes the AI verdict for what it decided, through the same path', async () => {
    aiOn();
    model = (ask) => goodVerdict(ask);
    const one = await overdueDecision(ballots);
    await autoDecideOverdue(getDb(), {
      onDecided: (decisionId) => explainResult(getDb(), decisionId),
    });
    const view = DecisionView.parse((await one.host.get(one.slug)).body);
    expect(view.result?.explanationSource).toBe('agent');
  });

  describe('POST /api/auto-decide', () => {
    const SECRET = 'a-long-random-secret-for-the-cron-route';
    const call = (headers: Record<string, string> = {}) =>
      new Browser().send(autoDecideRoute as Handler, 'POST', '/api/auto-decide', { headers });

    it('does not exist until AUTO_DECIDE_SECRET is set', async () => {
      expect((await call({ authorization: `Bearer ${SECRET}` })).status).toBe(404);
    });

    it('a missing or wrong bearer secret looks like the route does not exist', async () => {
      vi.stubEnv('AUTO_DECIDE_SECRET', SECRET);
      expect((await call()).status).toBe(404);
      expect((await call({ authorization: 'Bearer wrong' })).status).toBe(404);
      expect((await call({ authorization: `Bearer ${SECRET}x` })).status).toBe(404);
    });

    it('decides what is overdue and reports it', async () => {
      vi.stubEnv('AUTO_DECIDE_SECRET', SECRET);
      const one = await overdueDecision(ballots);
      const reply = await call({ authorization: `Bearer ${SECRET}` });
      expect(reply.status).toBe(200);
      expect(AutoDecideReport.parse(reply.body).decided).toContain(one.slug);
      expect(await status(one.slug)).toBe('decided');
      const again = await call({ authorization: `Bearer ${SECRET}` });
      expect(AutoDecideReport.parse(again.body).decided).not.toContain(one.slug);
    });
  });
});
