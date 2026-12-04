import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { GET as dashboardRoute } from '@/app/api/dashboard/route';
import { POST as ballotRoute } from '@/app/api/decisions/[slug]/ballot/route';
import { POST as decideRoute } from '@/app/api/decisions/[slug]/decide/route';
import { POST as eventsRoute } from '@/app/api/decisions/[slug]/events/route';
import { POST as createRoute } from '@/app/api/decisions/route';
import { GET as statsRoute } from '@/app/api/stats/route';
import { DashboardView, DecisionView, StatsResponse } from '@/contracts';
import { closeDb, getDb, setDbHandle, type DbHandle } from '@/lib/db';
import { defined } from '@/lib/defined';
import { computeStats } from '@/lib/stats';

import { openTestDb } from './db/test-db';

/**
 * The dashboard and stats APIs through the real route handlers on a real database. Each
 * "browser" is its own cookie jar, so a test can only see what that browser's cookies
 * prove: the point of the cross-host checks.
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

type Handler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const replies: string[] = [];

class Browser {
  readonly cookies = new Map<string, string>();

  async send(
    handler: Handler,
    method: 'GET' | 'POST',
    path: string,
    {
      slug,
      body,
      headers = {},
    }: { slug?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await handler(
      new NextRequest(`https://decide.test${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          ...(method === 'POST' && { 'content-type': 'application/json' }),
          ...(cookie && { cookie }),
          ...headers,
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
    replies.push(text);
    return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
  }

  async create(title: string, options = ['Sushi Zen', 'Pho Saigon', 'Taco Loco']) {
    const reply = await this.send(createRoute as Handler, 'POST', '/api/decisions', {
      body: { title, category: 'food', options: options.map((name) => ({ name })) },
    });
    expect(reply.status).toBe(201);
    return DecisionView.parse(reply.body);
  }

  async dashboard(query = '') {
    const reply = await this.send(dashboardRoute as Handler, 'GET', `/api/dashboard${query}`);
    expect(reply.status).toBe(200);
    return DashboardView.parse(reply.body);
  }

  ballot(slug: string, body: unknown) {
    return this.send(ballotRoute as Handler, 'POST', `/api/decisions/${slug}/ballot`, {
      slug,
      body,
    });
  }
  decide(slug: string) {
    return this.send(decideRoute as Handler, 'POST', `/api/decisions/${slug}/decide`, { slug });
  }
  event(slug: string, kind: string) {
    return this.send(eventsRoute as Handler, 'POST', `/api/decisions/${slug}/events`, {
      slug,
      body: { kind },
    });
  }
}

const slugs = (view: DashboardView) => view.decisions.map((decision) => decision.slug);
const card = (view: DashboardView, slug: string) =>
  defined(
    view.decisions.find((decision) => decision.slug === slug),
    `decision ${slug} on the dashboard`,
  );

describe('GET /api/dashboard', () => {
  const alice = new Browser();
  const bob = new Browser();
  let a1: DecisionView;
  let a2: DecisionView;
  let b1: DecisionView;

  beforeAll(async () => {
    a1 = await alice.create('Friday dinner');
    a2 = await alice.create('Movie night', ['Arrival', 'Heat']);
    b1 = await bob.create('Team lunch');
  });

  it('lists exactly the decisions this browser hosts, open first, newest first', async () => {
    const mine = await alice.dashboard();
    expect(new Set(slugs(mine))).toEqual(new Set([a1.slug, a2.slug]));
    const times = mine.decisions.map((decision) => decision.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(slugs(await bob.dashboard())).toEqual([b1.slug]);
    expect(slugs(await new Browser().dashboard())).toEqual([]);
  });

  it('never shows another host’s decisions, whatever cookie name a token is put under', async () => {
    const bobsToken = defined(bob.cookies.get(`gd_host_${b1.slug}`), 'Bob’s host cookie');
    const alicesToken = defined(alice.cookies.get(`gd_host_${a1.slug}`), 'Alice’s host cookie');

    // Bob's real token under the name of Alice's decision proves nothing about either.
    const swapped = new Browser();
    swapped.cookies.set(`gd_host_${a1.slug}`, bobsToken);
    expect(slugs(await swapped.dashboard())).toEqual([]);

    // Alice's token under her other decision's name doesn't open that one either.
    const mixed = new Browser();
    mixed.cookies.set(`gd_host_${a2.slug}`, alicesToken);
    expect(slugs(await mixed.dashboard())).toEqual([]);

    // Junk and unknown slugs are ignored; the one valid cookie still counts.
    const noisy = new Browser();
    noisy.cookies.set(`gd_host_${b1.slug}`, bobsToken);
    noisy.cookies.set('gd_host_zzzzzzzz', bobsToken);
    noisy.cookies.set(`gd_host_${a1.slug}`, 'not-a-token');
    noisy.cookies.set('gd_host_../../etc', alicesToken);
    expect(slugs(await noisy.dashboard())).toEqual([b1.slug]);

    // A voter's cookie isn't a host's.
    const voter = new Browser();
    expect((await voter.ballot(a1.slug, { name: 'Sam', votes: {} })).status).toBe(201);
    expect(slugs(await voter.dashboard())).toEqual([]);

    // A host link (?host=<token>) opens just the decision that token hosts.
    expect(slugs(await new Browser().dashboard(`?host=${alicesToken}`))).toEqual([a1.slug]);
    expect(slugs(await new Browser().dashboard('?host=nonsense'))).toEqual([]);
  });

  it('keeps votes secret until decided, then shows the tally', async () => {
    const sushi = defined(a1.options[0], 'Sushi Zen');
    const pho = defined(a1.options[1], 'Pho Saigon');
    const taco = defined(a1.options[2], 'Taco Loco');
    const maya = new Browser();
    const jo = new Browser();
    await maya.ballot(a1.slug, {
      name: 'Maya',
      votes: { [sushi.id]: 1, [pho.id]: 0, [taco.id]: -1 },
      vetoOptionId: taco.id,
      maxPrice: 2,
      dietary: ['vegetarian'],
      note: 'No peanuts please',
    });
    await jo.ballot(a1.slug, { name: 'Jo', votes: { [sushi.id]: -1, [pho.id]: 1 } });

    const open = card(await alice.dashboard(), a1.slug);
    expect(open.status).toBe('open');
    expect(open.voters.map((voter) => voter.displayName)).toEqual(['Sam', 'Maya', 'Jo']);
    // "Note for the host" reaches the host (and only the host can open this view).
    expect(open.voters.map((voter) => voter.note)).toEqual([null, 'No peanuts please', null]);
    expect(open.tally).toBeNull();
    expect(open.winner).toBeNull();

    expect((await alice.decide(a1.slug)).status).toBe(200);
    const decided = card(await alice.dashboard(), a1.slug);
    expect(decided.status).toBe('decided');
    // Sam skipped everything (😐 ×3). Sushi: Maya 👍, Jo 👎 → 1/1/1. Pho: Maya 😐, Jo 👍 →
    // 1/2/0. Taco: Maya 👎 and vetoed, Jo skipped → 0/2/1, 1 veto. Pho is the only survivor
    // nobody 👎'd (Taco is vetoed), so it wins.
    expect(decided.tally).toEqual([
      { optionId: sushi.id, name: 'Sushi Zen', up: 1, meh: 1, down: 1, vetoes: 0 },
      { optionId: pho.id, name: 'Pho Saigon', up: 1, meh: 2, down: 0, vetoes: 0 },
      { optionId: taco.id, name: 'Taco Loco', up: 0, meh: 2, down: 1, vetoes: 1 },
    ]);
    expect(decided.winner).toEqual({ name: 'Pho Saigon', nobodyHatesIt: true });

    // Open decisions sort first: Movie night is open, Friday dinner now decided.
    expect(slugs(await alice.dashboard())).toEqual([a2.slug, a1.slug]);
    // And Bob still sees only his own.
    expect(slugs(await bob.dashboard())).toEqual([b1.slug]);
  });

  it('counts who joined (opened the link) apart from who voted, never the host', async () => {
    const view = card(await alice.dashboard(), a2.slug);
    expect(view).toMatchObject({ joined: 0, voters: [] });

    const lurker = new Browser();
    const voter = new Browser();
    await lurker.event(a2.slug, 'ballot_opened');
    await lurker.event(a2.slug, 'ballot_opened'); // twice: still one person
    await voter.event(a2.slug, 'ballot_opened');
    await voter.ballot(a2.slug, { name: 'Robin', votes: {} });
    await alice.event(a2.slug, 'ballot_opened'); // the host, from the browser that created it

    const after = card(await alice.dashboard(), a2.slug);
    expect(after.voters).toHaveLength(1);
    expect(after.joined).toBe(2);
  });

  it('never sends a token, a hash, or anyone’s budget or dietary needs', () => {
    expect(replies.join('\n')).not.toMatch(/[0-9a-f]{64}/);
    const dashboards = replies.filter((text) => text.includes('"decisions"')).join('\n');
    for (const leak of ['TokenHash', 'maxPrice', 'dietary', 'vegetarian', 'gd_']) {
      expect(dashboards).not.toContain(leak);
    }
  });
});

describe('the anonymous browser id', () => {
  it('ties a "Start your own" tap to the decision the same browser makes next', async () => {
    const host = new Browser();
    const source = await host.create('Brunch');

    const guest = new Browser();
    expect((await guest.event(source.slug, 'start_own_clicked')).status).toBe(204);
    const id = guest.cookies.get('gd_browser');
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/); // issued by the first request that needed it
    await guest.create('Game night');
    expect(guest.cookies.get('gd_browser')).toBe(id); // kept, not replaced

    // A tap by someone who never creates anything.
    await new Browser().event(source.slug, 'start_own_clicked');

    const events = await getDb().event.findMany({
      where: { kind: { in: ['start_own_clicked', 'decision_created'] } },
      select: { kind: true, meta: true },
    });
    // Only the id's hash is stored, never the cookie value.
    expect(JSON.stringify(events)).not.toContain(defined(id, 'the browser id'));

    const stats = await computeStats(getDb());
    expect(stats.viralLoopRate).toEqual({ count: 1, of: 2, rate: 0.5 });
  });
});

describe('GET /api/stats', () => {
  const get = (headers: Record<string, string> = {}, query = '') =>
    new Browser().send(statsRoute as Handler, 'GET', `/api/stats${query}`, { headers });

  it('doesn’t exist without a STATS_KEY', async () => {
    vi.stubEnv('STATS_KEY', '');
    expect((await get({ 'x-stats-key': 'anything' })).status).toBe(404);
  });

  it('needs the key, in a header or ?key=', async () => {
    const key = 'stats-key-for-the-tests-0123';
    vi.stubEnv('STATS_KEY', key);
    expect((await get()).status).toBe(403);
    expect((await get({ 'x-stats-key': `${key}x` })).status).toBe(403);
    const byHeader = await get({ 'x-stats-key': key });
    expect(byHeader.status).toBe(200);
    const parsed = StatsResponse.parse(byHeader.body);
    expect(parsed.tiles).toHaveLength(6);
    expect((await get({}, `?key=${key}`)).status).toBe(200);
  });
});
