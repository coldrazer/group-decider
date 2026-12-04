import {
  LIMITS,
  nameKey,
  ResultLedger,
  type AddOption,
  type CreateDecision,
  type DecisionStatus,
  type SubmitBallot,
  type TrackEvent,
} from '@/contracts';
import { DEFAULT_DIETARY_CONFLICTS } from '@/domain/dietary';
import { decide, type EngineInput, type Rating } from '@/domain/engine';
import { explain } from '@/domain/explain';
import { inferredTags, withInferredTags } from '@/domain/suggest';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { generateSlug, generateToken, hashToken, verifyToken } from '@/lib/tokens';

import { normalizeSlug, optionOrder, voterOrder } from './decisions';
import { ApiProblem, MAX_DEADLINE_MS, decisionClosed, notFound } from './errors';

/**
 * Write side: everything that changes a decision, each in one transaction.
 *
 * Every write to an existing decision starts by locking its row (SELECT … FOR UPDATE),
 * so writes to one decision run one at a time. That is what makes Decide idempotent
 * under concurrent taps, keeps a ballot from landing after the result is frozen, and
 * stops two requests from both slipping under the 12-option or 30-voter cap.
 */

type Tx = Prisma.TransactionClient;

// Concurrent writes to one decision queue on its row lock, so allow time for the queue.
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 };

type LockedDecision = { id: string; status: DecisionStatus; hostTokenHash: string };

async function lockDecision(tx: Tx, slug: string): Promise<LockedDecision> {
  const normalized = normalizeSlug(slug);
  if (!normalized) throw notFound();
  const [row] = await tx.$queryRaw<LockedDecision[]>`
    SELECT id::text AS id, status::text AS status, host_token_hash AS "hostTokenHash"
    FROM decision
    WHERE slug = ${normalized}
    FOR UPDATE`;
  if (!row) throw notFound();
  return row;
}

const isHost = (decision: LockedDecision, hostToken: string | null) =>
  hostToken !== null && verifyToken(hostToken, decision.hostTokenHash);

/**
 * The name's tags always stay (a "Steakhouse" is a steakhouse). Chosen tags fill what
 * room is left under the option's tag cap.
 */
function storedTags(name: string, tags: readonly string[]): string[] {
  const all = withInferredTags(name, tags);
  if (all.length <= LIMITS.tagsPerOption) return all;
  const implied = new Set(inferredTags(name));
  const chosen = all.filter((tag) => !implied.has(tag));
  return [...implied, ...chosen].slice(0, LIMITS.tagsPerOption);
}

// ── Create ──────────────────────────────────────────────────────────────────────

const SLUG_ATTEMPTS = 5;

/**
 * Creates a decision, its options and a decision_created event in one transaction,
 * under a fresh slug (retried on the rare collision) and a fresh host token. The token
 * is returned once, for the host cookie; only its hash is stored.
 */
export async function createDecision(
  db: PrismaClient,
  input: CreateDecision,
  {
    newSlug = generateSlug,
    now = new Date(),
    browser,
  }: {
    newSlug?: () => string;
    now?: Date;
    /** Hashed anonymous browser id (src/server/browser-id.ts), for the viral-loop stat. */
    browser?: string;
  } = {},
): Promise<{ slug: string; hostToken: string }> {
  // The form checks this too, but only the server's clock counts.
  if (input.deadlineAt) {
    const left = Date.parse(input.deadlineAt) - now.getTime();
    if (left <= 0) {
      throw new ApiProblem('invalid_input', 'Pick a deadline in the future, or leave it empty.');
    }
    if (left > MAX_DEADLINE_MS) {
      throw new ApiProblem('invalid_input', 'Pick a deadline within the next year.');
    }
  }
  const hostToken = generateToken();
  const hostTokenHash = hashToken(hostToken);

  for (let attempt = 1; ; attempt++) {
    const slug = newSlug();
    try {
      await db.$transaction(async (tx) => {
        const decision = await tx.decision.create({
          data: {
            slug,
            title: input.title,
            category: input.category,
            context: input.context,
            deadlineAt: input.deadlineAt ? new Date(input.deadlineAt) : null,
            hostTokenHash,
            createdAt: now,
            options: {
              create: input.options.map(({ suggested, ...option }, position) => ({
                ...option,
                // Hand-typed options get the tags their name implies ("Prime Steakhouse" is a
                // steakhouse), so dietary limits rule them out too, not only ✨ chips.
                tags: storedTags(option.name, option.tags),
                position,
                addedBy: suggested ? ('agent' as const) : ('host' as const),
                // A millisecond apart: rows inserted in one transaction would otherwise
                // share a timestamp, and the engine's "added first" tie-break needs order.
                createdAt: new Date(now.getTime() + position),
              })),
            },
          },
          select: { id: true },
        });
        await tx.event.create({
          data: {
            decisionId: decision.id,
            kind: 'decision_created',
            meta: { options: input.options.length, ...(browser && { browser }) },
          },
        });
      }, TX_OPTIONS);
      return { slug, hostToken };
    } catch (error) {
      if (attempt < SLUG_ATTEMPTS && isUniqueViolation(error)) continue;
      throw error;
    }
  }
}

// The only unique column a new decision can collide on is its slug.
const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

// ── Add an option ───────────────────────────────────────────────────────────────

/**
 * Adds an option for the host, or for someone who has already voted. Refused once the
 * decision is made, past 12 options, or when the name is already on the list (ignoring
 * case and spacing).
 */
export async function addOption(
  db: PrismaClient,
  slug: string,
  input: AddOption,
  tokens: { hostToken: string | null; voterToken: string | null },
): Promise<void> {
  await db.$transaction(async (tx) => {
    const decision = await lockDecision(tx, slug);
    const host = isHost(decision, tokens.hostToken);
    const voter =
      !host && tokens.voterToken
        ? await tx.voter.findUnique({
            where: {
              decisionId_voterTokenHash: {
                decisionId: decision.id,
                voterTokenHash: hashToken(tokens.voterToken),
              },
            },
            select: { id: true },
          })
        : null;
    if (!host && !voter) {
      throw new ApiProblem('forbidden', 'Only the host or someone who has voted can add options.');
    }
    if (decision.status !== 'open') throw decisionClosed();

    const existing = await tx.option.findMany({
      where: { decisionId: decision.id },
      select: { name: true, position: true },
    });
    if (existing.length >= LIMITS.maxOptions) {
      throw new ApiProblem(
        'too_many_options',
        `A decision can have at most ${LIMITS.maxOptions} options.`,
      );
    }
    const key = nameKey(input.name);
    const twin = existing.find((option) => nameKey(option.name) === key);
    if (twin) {
      throw new ApiProblem('duplicate_option', `"${twin.name}" is already on the list.`);
    }

    const { suggested, ...option } = input;
    await tx.option.create({
      data: {
        decisionId: decision.id,
        ...option,
        tags: storedTags(option.name, option.tags),
        position: Math.max(-1, ...existing.map((other) => other.position)) + 1,
        // A ✨ Suggest chip is the agent's, whoever tapped it. The voter still gets the
        // credit row, which the "only voter-added options name a voter" CHECK ties to
        // added_by = 'voter', so an agent-added option names nobody.
        addedBy: suggested ? 'agent' : host ? 'host' : 'voter',
        addedByVoterId: !suggested && voter ? voter.id : null,
      },
    });
  }, TX_OPTIONS);
}

// ── Ballot ──────────────────────────────────────────────────────────────────────

/**
 * Creates or replaces the caller's ballot: their voter row and limits, all their votes,
 * and their veto. A caller without a voter token gets a new one (returned once, for the
 * cookie). Every option id must belong to this decision.
 */
export async function submitBallot(
  db: PrismaClient,
  slug: string,
  input: SubmitBallot,
  voterToken: string | null,
  { now = new Date() }: { now?: Date } = {},
): Promise<{ voterToken: string; created: boolean }> {
  const token = voterToken ?? generateToken();
  const voterTokenHash = hashToken(token);

  const created = await db.$transaction(async (tx) => {
    const decision = await lockDecision(tx, slug);
    if (decision.status !== 'open') throw decisionClosed();

    const optionIds = new Set(
      (await tx.option.findMany({ where: { decisionId: decision.id }, select: { id: true } })).map(
        ({ id }) => id,
      ),
    );
    const named = [
      ...Object.keys(input.votes),
      ...(input.vetoOptionId ? [input.vetoOptionId] : []),
    ];
    const unknown = named.filter((id) => !optionIds.has(id));
    if (unknown.length > 0) {
      throw new ApiProblem(
        'unknown_option',
        `${unknown.length === 1 ? 'An option on this ballot is' : 'Some options on this ballot are'} not part of this decision.`,
      );
    }

    const key = { decisionId_voterTokenHash: { decisionId: decision.id, voterTokenHash } };
    const existing = await tx.voter.findUnique({ where: key, select: { id: true } });
    if (!existing) {
      const voters = await tx.voter.count({ where: { decisionId: decision.id } });
      if (voters >= LIMITS.maxVoters) {
        throw new ApiProblem(
          'too_many_voters',
          `This decision already has ${LIMITS.maxVoters} voters, the most it can take.`,
        );
      }
    }

    const limits = {
      displayName: input.name,
      maxPrice: input.maxPrice,
      dietary: input.dietary,
      note: input.note,
    };
    const voter = await tx.voter.upsert({
      where: key,
      create: { decisionId: decision.id, voterTokenHash, submittedAt: now, ...limits },
      update: limits,
      select: { id: true },
    });

    await tx.vote.deleteMany({ where: { voterId: voter.id } });
    await tx.vote.createMany({
      data: Object.entries(input.votes).map(([optionId, value]) => ({
        voterId: voter.id,
        optionId,
        value,
      })),
    });
    if (input.vetoOptionId) {
      await tx.veto.upsert({
        where: { voterId: voter.id },
        create: { voterId: voter.id, optionId: input.vetoOptionId },
        update: { optionId: input.vetoOptionId },
      });
    } else {
      await tx.veto.deleteMany({ where: { voterId: voter.id } });
    }

    await tx.decision.updateMany({
      where: { id: decision.id, firstVoteAt: null },
      data: { firstVoteAt: now },
    });
    await tx.event.create({
      data: {
        decisionId: decision.id,
        kind: 'vote_submitted',
        meta: { changed: existing !== null },
      },
    });
    return existing === null;
  }, TX_OPTIONS);

  return { voterToken: token, created };
}

// ── Decide ──────────────────────────────────────────────────────────────────────

/**
 * Host only. Runs the engine on every ballot and freezes the result, in one
 * transaction holding the decision's row lock. If the decision is already made this
 * does nothing, so any number of concurrent taps produce exactly one result and all
 * see the same winner. Returns whether this call made the decision.
 */
export async function decideDecision(
  db: PrismaClient,
  slug: string,
  hostToken: string | null,
  { now = new Date() }: { now?: Date } = {},
): Promise<{ decidedNow: boolean; decisionId: string }> {
  return db.$transaction(async (tx) => {
    const decision = await lockDecision(tx, slug);
    if (!isHost(decision, hostToken)) {
      throw new ApiProblem('forbidden', 'Only the host of this decision can decide it.');
    }
    if (decision.status !== 'open') {
      const result = await tx.result.findUnique({
        where: { decisionId: decision.id },
        select: { decisionId: true },
      });
      if (!result) throw new Error(`Decision ${slug} is ${decision.status} but has no result`);
      return { decidedNow: false, decisionId: decision.id };
    }

    await freezeResult(tx, decision.id, now);
    return { decidedNow: true, decisionId: decision.id };
  }, TX_OPTIONS);
}

export type AutoDecideOutcome = 'decided' | 'not_overdue' | 'no_ballots' | 'already_decided';

/**
 * The deadline path to the same result as the Decide button: same lock, same engine, same
 * frozen result and `decided` event. It decides only a decision that is still open, past
 * its deadline and has at least one ballot (with none there is nothing to weigh, so it
 * stays open for the host). Anything else changes nothing, which is what makes a
 * scheduled run safe to repeat and safe to overlap with a host tapping Decide.
 */
export async function autoDecideDecision(
  db: PrismaClient,
  slug: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<{ outcome: AutoDecideOutcome; decisionId: string }> {
  return db.$transaction(async (tx) => {
    const decision = await lockDecision(tx, slug);
    const done = (outcome: AutoDecideOutcome) => ({ outcome, decisionId: decision.id });
    if (decision.status !== 'open') return done('already_decided');

    // Read under the lock, so a decision that was just decided can't be decided again.
    const [row] = await tx.$queryRaw<{ overdue: boolean; voters: number }[]>`
      SELECT d.deadline_at IS NOT NULL AND d.deadline_at < ${now} AS overdue,
             (SELECT count(*)::int FROM voter v WHERE v.decision_id = d.id) AS voters
      FROM decision d
      WHERE d.id = ${decision.id}::uuid`;
    if (!row?.overdue) return done('not_overdue');
    if (row.voters === 0) return done('no_ballots');

    await freezeResult(tx, decision.id, now);
    return done('decided');
  }, TX_OPTIONS);
}

/** Open decisions whose deadline has passed, oldest deadline first. */
export async function findOverdueSlugs(
  db: PrismaClient,
  { now = new Date() }: { now?: Date } = {},
): Promise<string[]> {
  const rows = await db.decision.findMany({
    where: { status: 'open', deadlineAt: { lt: now } },
    select: { slug: true },
    orderBy: [{ deadlineAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map((row) => row.slug);
}

/**
 * Runs the engine on an open decision's ballots and freezes the result: status
 * deciding → result row with the template explanation → decided, plus a decided event.
 * The caller holds the decision's row lock (the seed reuses this for its demo result).
 */
export async function freezeResult(tx: Tx, decisionId: string, now: Date): Promise<void> {
  // Only ever visible inside this transaction. The AI verdict is written after it commits
  // (src/server/verdict.ts), so a decision is never left half-decided waiting on a model.
  await tx.decision.update({ where: { id: decisionId }, data: { status: 'deciding' } });

  const input = await loadEngineInput(tx, decisionId);
  const result = decide(input);
  // Parsed before it's written, like on every read, so a malformed ledger fails here.
  const ledger = ResultLedger.parse({
    eliminated: result.eliminated,
    relaxations: result.relaxations,
    compromises: result.compromises,
    scores: result.ranking,
  });

  await tx.result.create({
    data: {
      decisionId,
      winnerOptionId: result.winner.optionId,
      runnerUpOptionId: result.runnerUp?.optionId ?? null,
      nobodyHatesIt: result.nobodyHatesIt,
      ...ledger,
      explanation: explain(result),
      explanationSource: 'template',
      engineVersion: result.engineVersion,
    },
  });
  await tx.decision.update({
    where: { id: decisionId },
    data: { status: 'decided', decidedAt: now },
  });
  await tx.event.create({
    data: {
      decisionId,
      kind: 'decided',
      meta: { engineVersion: result.engineVersion, voters: input.voters.length },
      createdAt: now,
    },
  });
}

/** Every option and ballot of a decision, in the shape the engine takes. */
async function loadEngineInput(tx: Tx, decisionId: string): Promise<EngineInput> {
  // One after the other: an interactive transaction is a single connection anyway.
  const options = await tx.option.findMany({
    where: { decisionId },
    select: { id: true, name: true, priceTier: true, tags: true, createdAt: true },
    orderBy: optionOrder,
  });
  const voters = await tx.voter.findMany({
    where: { decisionId },
    select: {
      id: true,
      displayName: true,
      maxPrice: true,
      dietary: true,
      votes: { select: { optionId: true, value: true } },
      veto: { select: { optionId: true } },
    },
    orderBy: voterOrder,
  });
  return {
    options,
    voters: voters.map((voter) => ({
      id: voter.id,
      name: voter.displayName,
      // The database only holds -1, 0 or 1 (vote_value_check); the engine re-checks.
      votes: Object.fromEntries(
        voter.votes.map(({ optionId, value }) => [optionId, value as Rating]),
      ),
      vetoOptionId: voter.veto?.optionId ?? null,
      maxPrice: voter.maxPrice,
      dietary: voter.dietary,
    })),
    dietaryConflicts: DEFAULT_DIETARY_CONFLICTS,
  };
}

// ── Events ──────────────────────────────────────────────────────────────────────

/** Logs one of the four events a browser may report (receipt views, shares, …). */
export async function trackEvent(
  db: PrismaClient,
  slug: string,
  input: TrackEvent,
  { browser }: { browser?: string } = {},
): Promise<void> {
  const normalized = normalizeSlug(slug);
  if (!normalized) throw notFound();
  const decision = await db.decision.findUnique({
    where: { slug: normalized },
    select: { id: true },
  });
  if (!decision) throw notFound();
  await db.event.create({
    data: {
      decisionId: decision.id,
      kind: input.kind,
      meta: {
        ...(input.channel && { channel: input.channel }),
        ...(browser && { browser }),
      },
    },
  });
}
