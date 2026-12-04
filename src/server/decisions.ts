import { DecisionView, ResultLedger, ResultView, SLUG_PATTERN, type OptionRef } from '@/contracts';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';

/**
 * Read side: database rows → the public views in src/contracts.
 *
 * Every query names its columns with `select`, so token hashes are never even
 * fetched, and every view is parsed with its strict schema before it leaves here.
 */

const iso = (date: Date) => date.toISOString();
const isoOrNull = (date: Date | null) => (date ? date.toISOString() : null);

/** Slugs are lowercase; accept a link someone retyped with capitals. */
export const normalizeSlug = (slug: string) => {
  const normalized = slug.trim().toLowerCase();
  return SLUG_PATTERN.test(normalized) ? normalized : null;
};

/** Host order: the ballot's order, and the order the engine sees options in. */
export const optionOrder = [
  { position: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.OptionOrderByWithRelationInput[];

/** First ballot first; changing a ballot keeps a voter's place. */
export const voterOrder = [
  { submittedAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.VoterOrderByWithRelationInput[];

/** Who is asking, as token hashes from their cookies (src/server/identity.ts). */
export type Viewer = { hostTokenHash: string | null; voterTokenHash: string | null };
export const ANONYMOUS: Viewer = { hostTokenHash: null, voterTokenHash: null };

const ballotSelect = {
  votes: { select: { optionId: true, value: true } },
  veto: { select: { optionId: true } },
} satisfies Prisma.VoterSelect;

type BallotRow = Prisma.VoterGetPayload<{ select: typeof ballotSelect }>;

const ballotOf = ({ votes, veto }: BallotRow) => ({
  votes: Object.fromEntries(votes.map(({ optionId, value }) => [optionId, value])),
  vetoOptionId: veto?.optionId ?? null,
});

const resultSelect = {
  winnerOptionId: true,
  runnerUpOptionId: true,
  nobodyHatesIt: true,
  eliminated: true,
  relaxations: true,
  compromises: true,
  scores: true,
  explanation: true,
  explanationSource: true,
  engineVersion: true,
} satisfies Prisma.ResultSelect;

const decisionSelect = {
  id: true,
  slug: true,
  title: true,
  category: true,
  context: true,
  status: true,
  deadlineAt: true,
  createdAt: true,
  firstVoteAt: true,
  decidedAt: true,
  options: {
    select: { id: true, name: true, priceTier: true, tags: true, addedBy: true, position: true },
    orderBy: optionOrder,
  },
  voters: {
    select: { id: true, displayName: true, submittedAt: true, ...ballotSelect },
    orderBy: voterOrder,
  },
  result: { select: resultSelect },
} satisfies Prisma.DecisionSelect;

type DecisionRow = Prisma.DecisionGetPayload<{ select: typeof decisionSelect }>;

/**
 * The public view of a decision, or null if no decision has this slug. `viewer` only
 * adds what the caller may see about themselves: whether they host it, and their own
 * ballot. Other voters' ballots appear once the decision is made; their limits and
 * notes never do.
 */
export async function getDecisionView(
  db: PrismaClient,
  slug: string,
  viewer: Viewer = ANONYMOUS,
): Promise<DecisionView | null> {
  const normalized = normalizeSlug(slug);
  if (!normalized) return null;
  const row = await db.decision.findUnique({
    where: { slug: normalized },
    select: decisionSelect,
  });
  if (!row) return null;

  // Matched in SQL, so the stored hashes are never even read into the app.
  const [isHost, own] = await Promise.all([
    viewer.hostTokenHash
      ? db.decision
          .count({ where: { id: row.id, hostTokenHash: viewer.hostTokenHash } })
          .then((count) => count > 0)
      : false,
    viewer.voterTokenHash
      ? db.voter.findUnique({
          where: {
            decisionId_voterTokenHash: {
              decisionId: row.id,
              voterTokenHash: viewer.voterTokenHash,
            },
          },
          select: {
            id: true,
            displayName: true,
            maxPrice: true,
            dietary: true,
            note: true,
            submittedAt: true,
            ...ballotSelect,
          },
        })
      : null,
  ]);

  const decided = row.status === 'decided';
  return DecisionView.parse({
    slug: row.slug,
    title: row.title,
    category: row.category,
    context: row.context,
    status: row.status,
    deadlineAt: isoOrNull(row.deadlineAt),
    createdAt: iso(row.createdAt),
    firstVoteAt: isoOrNull(row.firstVoteAt),
    decidedAt: isoOrNull(row.decidedAt),
    options: row.options,
    voters: row.voters.map((voter) => ({
      id: voter.id,
      displayName: voter.displayName,
      submitted: true,
      submittedAt: iso(voter.submittedAt),
      ballot: decided ? ballotOf(voter) : null,
    })),
    result: toResultView(row),
    viewer: {
      isHost,
      ballot: own && {
        voterId: own.id,
        displayName: own.displayName,
        ...ballotOf(own),
        maxPrice: own.maxPrice,
        dietary: own.dietary,
        note: own.note,
        submittedAt: iso(own.submittedAt),
      },
    },
  });
}

/** The frozen result with options filled in, or null if the decision isn't decided. */
export async function getResultView(db: PrismaClient, slug: string): Promise<ResultView | null> {
  const normalized = normalizeSlug(slug);
  if (!normalized) return null;
  const row = await db.decision.findUnique({
    where: { slug: normalized },
    select: decisionSelect,
  });
  return row ? toResultView(row) : null;
}

function toResultView(row: DecisionRow): ResultView | null {
  const { result } = row;
  if (row.status !== 'decided' || !result || !row.decidedAt) return null;

  const options = new Map(row.options.map((option) => [option.id, option]));
  const ref = (id: string): OptionRef => {
    const option = options.get(id);
    if (!option) throw new Error(`Result for /d/${row.slug} refers to unknown option ${id}`);
    return { id: option.id, name: option.name, priceTier: option.priceTier };
  };

  const ledger = ResultLedger.parse({
    eliminated: result.eliminated,
    relaxations: result.relaxations,
    compromises: result.compromises,
    scores: result.scores,
  });

  return ResultView.parse({
    slug: row.slug,
    title: row.title,
    decidedAt: iso(row.decidedAt),
    voterCount: row.voters.length,
    winner: ref(result.winnerOptionId),
    runnerUp: result.runnerUpOptionId ? ref(result.runnerUpOptionId) : null,
    nobodyHatesIt: result.nobodyHatesIt,
    ranking: ledger.scores.map(({ optionId, name: _frozenName, ...score }) => ({
      option: ref(optionId),
      ...score,
    })),
    eliminated: ledger.eliminated.map(({ optionId, reasons }) => ({
      option: ref(optionId),
      reasons,
    })),
    relaxations: ledger.relaxations,
    compromises: ledger.compromises.map(({ bestOptionId, ...rest }) => ({
      ...rest,
      bestOption: ref(bestOptionId),
    })),
    explanation: result.explanation,
    explanationSource: result.explanationSource,
    engineVersion: result.engineVersion,
  });
}
