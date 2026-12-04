import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DbHandle } from '@/lib/db';
import { generateSlug, generateToken, hashToken } from '@/lib/tokens';

import { openTestDb } from './test-db';

let handle: DbHandle;
beforeAll(async () => {
  handle = await openTestDb();
});
afterAll(() => handle.close());

async function makeDecision() {
  const { db } = handle;
  const decision = await db.decision.create({
    data: {
      slug: generateSlug(),
      title: 'Friday dinner',
      category: 'food',
      hostTokenHash: hashToken(generateToken()),
      options: {
        create: [
          { name: 'Pho Saigon', priceTier: 1, addedBy: 'host', position: 0 },
          { name: 'Taco Loco', addedBy: 'host', position: 1 },
        ],
      },
    },
    include: { options: { orderBy: { position: 'asc' } } },
  });
  const voter = await db.voter.create({
    data: {
      decisionId: decision.id,
      displayName: 'Maya',
      voterTokenHash: hashToken(generateToken()),
      maxPrice: 2,
      dietary: ['vegetarian'],
    },
  });
  const [first, second] = decision.options as [
    (typeof decision.options)[number],
    (typeof decision.options)[number],
  ];
  return { decision, voter, first, second };
}

describe('schema', () => {
  it('creates every table, with Postgres generating ids and defaults', async () => {
    const { decision, voter, first } = await makeDecision();
    expect(decision.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(decision.status).toBe('open');
    expect(decision.createdAt).toBeInstanceOf(Date);
    expect(first.tags).toEqual([]);
    expect(voter.submittedAt).toBeInstanceOf(Date);

    const tables = await handle.db.$queryRaw<{ table_name: string }[]>`
      SELECT table_name::text FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`;
    expect(tables.map((row) => row.table_name)).toEqual([
      '_prisma_migrations',
      'ai_usage',
      'decision',
      'event',
      'option',
      'rate_limit',
      'result',
      'veto',
      'vote',
      'voter',
    ]);
  });

  it('creates the requested indexes', async () => {
    const indexes = await handle.db.$queryRaw<{ indexname: string }[]>`
      SELECT indexname::text FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`;
    expect(indexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'decision_slug_key',
        'decision_status_deadline_at_idx',
        'option_decision_id_idx',
        'voter_decision_id_idx',
        'event_decision_id_kind_idx',
        'event_kind_created_at_idx',
      ]),
    );
  });

  it('keeps price tiers, votes and slugs in range', async () => {
    const { db } = handle;
    const { decision, voter, first } = await makeDecision();

    await expect(
      db.option.create({
        data: { decisionId: decision.id, name: 'Too fancy', priceTier: 5, addedBy: 'host' },
      }),
    ).rejects.toThrow(/option_price_tier_check/);
    await expect(
      db.voter.update({ where: { id: voter.id }, data: { maxPrice: 0 } }),
    ).rejects.toThrow(/voter_max_price_check/);
    await expect(
      db.vote.create({ data: { voterId: voter.id, optionId: first.id, value: 2 } }),
    ).rejects.toThrow(/vote_value_check/);
    await expect(
      db.decision.update({ where: { id: decision.id }, data: { slug: 'olive123' } }),
    ).rejects.toThrow(/decision_slug_check/);
  });

  it('only ever stores token hashes', async () => {
    const { db } = handle;
    const { decision } = await makeDecision();
    await expect(
      db.decision.update({ where: { id: decision.id }, data: { hostTokenHash: generateToken() } }),
    ).rejects.toThrow(/decision_host_token_hash_check/);
  });

  it('allows one veto per voter and one vote per voter per option', async () => {
    const { db } = handle;
    const { voter, first, second } = await makeDecision();

    await db.veto.create({ data: { voterId: voter.id, optionId: first.id } });
    await expect(
      db.veto.create({ data: { voterId: voter.id, optionId: second.id } }),
    ).rejects.toThrow(/Unique constraint/);

    await db.vote.create({ data: { voterId: voter.id, optionId: first.id, value: 1 } });
    await expect(
      db.vote.create({ data: { voterId: voter.id, optionId: first.id, value: -1 } }),
    ).rejects.toThrow(/Unique constraint/);
  });

  it('sets decided_at exactly when the status is decided', async () => {
    const { db } = handle;
    const { decision } = await makeDecision();
    await expect(
      db.decision.update({ where: { id: decision.id }, data: { status: 'decided' } }),
    ).rejects.toThrow(/decision_decided_at_check/);
    await db.decision.update({
      where: { id: decision.id },
      data: { status: 'decided', decidedAt: new Date() },
    });
  });

  it('deleting a decision removes everything it owns, results included', async () => {
    const { db } = handle;
    const { decision, voter, first, second } = await makeDecision();
    await db.vote.create({ data: { voterId: voter.id, optionId: first.id, value: 1 } });
    await db.veto.create({ data: { voterId: voter.id, optionId: second.id } });
    await db.event.create({ data: { decisionId: decision.id, kind: 'decision_created' } });
    await db.decision.update({
      where: { id: decision.id },
      data: { status: 'decided', decidedAt: new Date() },
    });
    await db.result.create({
      data: {
        decisionId: decision.id,
        winnerOptionId: first.id,
        nobodyHatesIt: true,
        explanation: 'Pho Saigon wins.',
        explanationSource: 'template',
        engineVersion: 'test',
      },
    });

    // A winning option can't be deleted out from under its result…
    await expect(db.option.delete({ where: { id: first.id } })).rejects.toThrow();
    // …but the whole decision can go in one statement.
    await db.decision.delete({ where: { id: decision.id } });

    const where = { decisionId: decision.id };
    expect(await db.option.count({ where })).toBe(0);
    expect(await db.voter.count({ where })).toBe(0);
    expect(await db.event.count({ where })).toBe(0);
    expect(await db.result.count({ where })).toBe(0);
    expect(await db.vote.count({ where: { voterId: voter.id } })).toBe(0);
    expect(await db.veto.count({ where: { voterId: voter.id } })).toBe(0);
  });

  it('rolls back interactive transactions that throw', async () => {
    const { db } = handle;
    const slug = generateSlug();
    await expect(
      db.$transaction(async (tx) => {
        await tx.decision.create({
          data: { slug, title: 'Doomed', category: 'custom', hostTokenHash: 'a'.repeat(64) },
        });
        throw new Error('changed my mind');
      }),
    ).rejects.toThrow('changed my mind');
    expect(await db.decision.count({ where: { slug } })).toBe(0);
  });
});
