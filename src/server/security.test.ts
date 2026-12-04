import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { POST as ballotRoute } from '@/app/api/decisions/[slug]/ballot/route';
import { POST as decideRoute } from '@/app/api/decisions/[slug]/decide/route';
import { POST as eventsRoute } from '@/app/api/decisions/[slug]/events/route';
import { POST as optionsRoute } from '@/app/api/decisions/[slug]/options/route';
import { POST as suggestRoute } from '@/app/api/decisions/[slug]/suggest/route';
import { POST as createRoute } from '@/app/api/decisions/route';
import { POST as draftSuggestRoute } from '@/app/api/suggest/route';
import { ApiError, DecisionView, LIMITS } from '@/contracts';
import { closeDb, getDb, setDbHandle, type DbHandle } from '@/lib/db';
import { defined } from '@/lib/defined';
import { generateToken, hashToken, verifyToken } from '@/lib/tokens';

import { openTestDb } from './db/test-db';
import { RATE_LIMITS, clientKey } from './rate-limit';

/**
 * Pass C of the hardening (SECURITY_FINDINGS.md): who may change what, the tokens, the
 * rate limits under a burst, and input bounds. Real route handlers, a real database; each
 * "browser" has its own cookies and its own address.
 */

const databaseUrl = process.env.TEST_DATABASE_URL?.trim() || 'memory:';
let handle: DbHandle;

beforeAll(async () => {
  handle = await openTestDb();
  vi.stubEnv('DATABASE_URL', databaseUrl);
  setDbHandle(databaseUrl, handle);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('DATABASE_URL', databaseUrl);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});

type Handler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

let addresses = 0;

class Browser {
  readonly cookies = new Map<string, string>();
  constructor(readonly ip = `198.51.100.${++addresses % 250}`) {}

  async send(
    handler: Handler,
    path: string,
    { slug, body }: { slug?: string; body?: unknown } = {},
  ) {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await handler(
      new NextRequest(`https://decide.test${path}`, {
        method: 'POST',
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': this.ip,
          ...(cookie && { cookie }),
        },
      }),
      { params: Promise.resolve<Record<string, string>>(slug ? { slug } : {}) },
    );
    for (const header of response.headers.getSetCookie()) {
      const [pair = ''] = header.split(';');
      const [name = '', value = ''] = pair.split('=');
      this.cookies.set(name, value);
    }
    const text = await response.text();
    return {
      status: response.status,
      body: text ? (JSON.parse(text) as unknown) : null,
      retryAfter: response.headers.get('retry-after'),
      setCookies: response.headers.getSetCookie(),
    };
  }

  create(title = 'Friday dinner', options = ['Pho Saigon', 'Sushi Zen', 'Taco Loco']) {
    return this.send(createRoute as Handler, '/api/decisions', {
      body: { title, category: 'food', options: options.map((name) => ({ name })) },
    });
  }
  ballot(slug: string, body: unknown) {
    return this.send(ballotRoute as Handler, `/api/decisions/${slug}/ballot`, { slug, body });
  }
  decide(slug: string) {
    return this.send(decideRoute as Handler, `/api/decisions/${slug}/decide`, { slug });
  }
  addOption(slug: string, name: string) {
    return this.send(optionsRoute as Handler, `/api/decisions/${slug}/options`, {
      slug,
      body: { name },
    });
  }
  event(slug: string) {
    return this.send(eventsRoute as Handler, `/api/decisions/${slug}/events`, {
      slug,
      body: { kind: 'receipt_viewed' },
    });
  }
  suggest(slug: string) {
    return this.send(suggestRoute as Handler, `/api/decisions/${slug}/suggest`, { slug });
  }
  suggestDraft() {
    return this.send(draftSuggestRoute as Handler, '/api/suggest', {
      body: { title: 'Lunch', category: 'food' },
    });
  }
}

const view = (reply: { body: unknown }) => DecisionView.parse(reply.body);
const errorOf = (reply: { body: unknown }) => ApiError.parse(reply.body).error;

async function newDecision(host = new Browser()) {
  const reply = await host.create();
  expect(reply.status).toBe(201);
  return { host, decision: view(reply) };
}

// ── C6: every mutating handler checks the right cookie ──────────────────────────────

describe('authorization', () => {
  it('voter A can’t change voter B’s ballot, whatever they send', async () => {
    const { decision } = await newDecision();
    const [pho, sushi] = decision.options.map((option) => option.id);
    const a = new Browser();
    const b = new Browser();
    await b.ballot(decision.slug, { name: 'Bea', votes: { [defined(pho)]: 1 } });
    const bToken = defined(b.cookies.get(`gd_voter_${decision.slug}`));

    // A votes, then resubmits "as Bea": names aren't identity, A's cookie is.
    await a.ballot(decision.slug, { name: 'Al', votes: { [defined(pho)]: -1 } });
    await a.ballot(decision.slug, { name: 'Bea', votes: { [defined(sushi)]: -1 } });
    // A forged voter token is a new, separate voter, never Bea.
    const forger = new Browser();
    forger.cookies.set(`gd_voter_${decision.slug}`, generateToken());
    expect((await forger.ballot(decision.slug, { name: 'Bea', votes: {} })).status).toBe(201);

    const bea = await getDb().voter.findFirstOrThrow({
      where: { decision: { slug: decision.slug }, voterTokenHash: hashToken(bToken) },
      select: { displayName: true, votes: { select: { optionId: true, value: true } } },
    });
    expect(bea).toEqual({ displayName: 'Bea', votes: [{ optionId: pho, value: 1 }] });
    expect(await getDb().voter.count({ where: { decision: { slug: decision.slug } } })).toBe(3);
  });

  it('a host cookie for decision X can’t decide or extend decision Y', async () => {
    const x = await newDecision();
    const y = await newDecision();
    await new Browser().ballot(y.decision.slug, { name: 'Sam', votes: {} });

    // X's host, with its own cookie for X, calls Y.
    expect((await x.host.decide(y.decision.slug)).status).toBe(403);
    expect((await x.host.addOption(y.decision.slug, 'Burgers')).status).toBe(403);
    expect((await x.host.suggest(y.decision.slug)).status).toBe(403);
    // X's token, put under Y's cookie name.
    const thief = new Browser();
    thief.cookies.set(
      `gd_host_${y.decision.slug}`,
      defined(x.host.cookies.get(`gd_host_${x.decision.slug}`)),
    );
    const refused = await thief.decide(y.decision.slug);
    expect(refused.status).toBe(403);
    expect(errorOf(refused).code).toBe('forbidden');
    expect(
      (await getDb().decision.findUniqueOrThrow({ where: { slug: y.decision.slug } })).status,
    ).toBe('open');
    // Y's own host can.
    expect((await y.host.decide(y.decision.slug)).status).toBe(200);
  });
});

// ── C7: tokens and cookies ──────────────────────────────────────────────────────────

describe('tokens and cookies', () => {
  it('tokens are 32 random bytes; only their peppered hash is stored; compared in constant time', async () => {
    const token = generateToken();
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(new Set(Array.from({ length: 200 }, generateToken)).size).toBe(200);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyToken(token, hashToken(token))).toBe(true);
    expect(verifyToken(generateToken(), hashToken(token))).toBe(false);

    const { host, decision } = await newDecision();
    const hostToken = defined(host.cookies.get(`gd_host_${decision.slug}`));
    const row = await getDb().decision.findUniqueOrThrow({
      where: { slug: decision.slug },
      select: { hostTokenHash: true },
    });
    expect(row.hostTokenHash).toBe(hashToken(hostToken));
    expect(row.hostTokenHash).not.toContain(hostToken);
  });

  it('every cookie is httpOnly, Secure, SameSite=Lax', async () => {
    const browser = new Browser();
    const created = await browser.create();
    const slug = view(created).slug;
    const voted = await new Browser().ballot(slug, { name: 'Sam', votes: {} });
    const headers = [...created.setCookies, ...voted.setCookies];
    expect(headers.map((header) => header.split('=')[0])).toEqual(
      expect.arrayContaining([`gd_host_${slug}`, `gd_voter_${slug}`, 'gd_browser']),
    );
    for (const header of headers) {
      expect(header).toMatch(/; HttpOnly/i);
      expect(header).toMatch(/; Secure/i);
      expect(header).toMatch(/; SameSite=Lax/i);
    }
  });
});

// ── C8: rate limits, burst-tested ───────────────────────────────────────────────────

describe('rate limits', () => {
  const exact = () => vi.stubEnv('RATE_LIMIT_SCALE', '1'); // the real limits, not the test scale

  it(`create: ${RATE_LIMITS.create.limit} an hour per client, then 429 with Retry-After`, async () => {
    exact();
    const burst = new Browser();
    const replies = await Promise.all(
      Array.from({ length: RATE_LIMITS.create.limit + 3 }, () => burst.create()),
    );
    const statuses = replies.map((reply) => reply.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(RATE_LIMITS.create.limit);
    const limited = replies.filter((reply) => reply.status === 429);
    expect(limited).toHaveLength(3);
    expect(errorOf(defined(limited[0])).code).toBe('rate_limited');
    expect(Number(limited[0]?.retryAfter)).toBeGreaterThan(0);
    // Somebody else is unaffected.
    expect((await new Browser().create()).status).toBe(201);
  });

  it(`ballot: ${RATE_LIMITS.ballot.limit} a minute per client per decision`, async () => {
    const { decision } = await newDecision();
    const other = await newDecision();
    exact();
    const voter = new Browser();
    const replies = [];
    for (let n = 0; n < RATE_LIMITS.ballot.limit + 2; n++) {
      replies.push(await voter.ballot(decision.slug, { name: 'Sam', votes: {} }));
    }
    expect(replies.filter((reply) => reply.status < 300)).toHaveLength(RATE_LIMITS.ballot.limit);
    expect(replies.at(-1)?.status).toBe(429);
    // The same client on another decision, and another client here, still get through.
    expect((await voter.ballot(other.decision.slug, { name: 'Sam', votes: {} })).status).toBe(201);
    expect((await new Browser().ballot(decision.slug, { name: 'Jo', votes: {} })).status).toBe(201);
  });

  it(`events: ${RATE_LIMITS.events.limit} a minute per client`, async () => {
    const { decision } = await newDecision();
    exact();
    const client = new Browser();
    const replies = await Promise.all(
      Array.from({ length: RATE_LIMITS.events.limit + 5 }, () => client.event(decision.slug)),
    );
    expect(replies.filter((reply) => reply.status === 204)).toHaveLength(RATE_LIMITS.events.limit);
    expect(replies.filter((reply) => reply.status === 429)).toHaveLength(5);
  });

  it(`suggest: ${RATE_LIMITS.suggest.limit} requests a minute per client, on both routes; AI calls capped per decision`, async () => {
    const { host, decision } = await newDecision();
    exact();
    const replies = [];
    for (let n = 0; n < RATE_LIMITS.suggest.limit + 1; n++)
      replies.push(await host.suggest(decision.slug));
    expect(replies.filter((reply) => reply.status === 200)).toHaveLength(RATE_LIMITS.suggest.limit);
    expect(replies.at(-1)?.status).toBe(429);
    // The draft route shares the budget.
    expect((await host.suggestDraft()).status).toBe(429);
    // The AI quota is separate and per decision (5), enforced in SQL: ai-api.test.ts
    // bursts 8 concurrent calls and sees exactly 5 reach the model.
    expect(LIMITS.aiSuggestCalls).toBe(5);
  });

  it('the client is the address the proxy added, not one the client wrote', () => {
    const headers = (forwarded: string) => new Headers({ 'x-forwarded-for': forwarded });
    // A client can prepend anything; the proxy appends what it saw, last.
    expect(clientKey(headers('1.1.1.1, 203.0.113.7'))).toBe('ip:203.0.113.7');
    expect(clientKey(headers('9.9.9.9, 8.8.8.8, 203.0.113.7'))).toBe('ip:203.0.113.7');
    vi.stubEnv('TRUST_PROXY_HOPS', '2');
    expect(clientKey(headers('9.9.9.9, 203.0.113.7, 10.0.0.1'))).toBe('ip:203.0.113.7');
    vi.stubEnv('TRUST_PROXY_HOPS', '0'); // exposed directly: the header proves nothing
    const cookies = new Map([['gd_browser', { value: generateToken() }]]);
    expect(clientKey(headers('203.0.113.7'), cookies)).toMatch(/^browser:[0-9a-f]{32}$/);
    expect(clientKey(headers('203.0.113.7'))).toBe('anonymous');
  });
});

// ── C9: bounded inputs ──────────────────────────────────────────────────────────────

describe('input bounds', () => {
  it('strips control and invisible characters; refuses HTML in names', async () => {
    const browser = new Browser();
    const created = await browser.send(createRoute as Handler, '/api/decisions', {
      body: {
        title: 'Friday\u0000 dinner‮\n',
        category: 'food',
        options: [{ name: 'Pho​ Saigon' }, { name: 'Tacos & "more" <3' }],
      },
    });
    expect(created.status).toBe(201);
    const decision = view(created);
    expect(decision.title).toBe('Friday dinner');
    expect(decision.options.map((option) => option.name)).toEqual([
      'Pho Saigon',
      'Tacos & "more" <3',
    ]);

    for (const name of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', 'a</b>']) {
      const reply = await browser.addOption(decision.slug, name);
      expect(reply.status, name).toBe(400);
      expect(errorOf(reply).message).toMatch(/can't contain HTML/);
    }
    const voter = await new Browser().ballot(decision.slug, { name: '<b>Sam</b>', votes: {} });
    expect(voter.status).toBe(400);
  });

  it('bounds lengths and array sizes', async () => {
    const browser = new Browser();
    const tooMany = await browser.create(
      'Too many',
      Array.from({ length: LIMITS.maxOptions + 1 }, (_, n) => `Option ${n}`),
    );
    expect(tooMany.status).toBe(400);
    expect((await browser.create('x'.repeat(LIMITS.title + 1))).status).toBe(400);
    expect((await browser.create('x'.repeat(LIMITS.title * 5))).status).toBe(400);

    const { decision } = await newDecision();
    const votes = Object.fromEntries(
      Array.from({ length: LIMITS.maxOptions + 1 }, () => [crypto.randomUUID(), 1]),
    );
    const reply = await new Browser().ballot(decision.slug, { name: 'Sam', votes });
    expect(reply.status).toBe(400);
    expect(errorOf(reply).message).toMatch(/at most 12 options/);
  });
});
