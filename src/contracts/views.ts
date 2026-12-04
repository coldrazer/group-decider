import { z } from 'zod';

import {
  Category,
  DecisionStatus,
  ExplanationSource,
  IsoDateTime,
  OptionAddedBy,
  PriceTier,
  Rating,
  Slug,
  Uuid,
} from './common';

/**
 * What pages and the API show about a decision. Public: anyone with the link sees it. Every object is strict, so a stray field such as a token hash
 * makes parsing fail instead of leaking.
 */

export const OptionView = z.strictObject({
  id: Uuid,
  name: z.string(),
  priceTier: PriceTier.nullable(),
  tags: z.array(z.string()),
  addedBy: OptionAddedBy,
  position: z.int(),
});
export type OptionView = z.infer<typeof OptionView>;

/** What everyone sees of a ballot once the decision is made: ratings and veto, not limits. */
export const PublicBallot = z.strictObject({
  /** Keyed by option id. Options a voter skipped count as 😐 and are left out. */
  votes: z.record(Uuid, Rating),
  vetoOptionId: Uuid.nullable(),
});
export type PublicBallot = z.infer<typeof PublicBallot>;

/**
 * Voters are public by name. Their ratings and veto stay hidden until the decision is
 * made; their budget, dietary needs and note are never shown to anyone else.
 */
export const VoterView = z.strictObject({
  id: Uuid,
  displayName: z.string(),
  /** Always true today: a voter exists once their first ballot is in. */
  submitted: z.boolean(),
  /** When their first ballot came in. Changing a ballot keeps their place in the list. */
  submittedAt: IsoDateTime,
  /** null while voting is open. */
  ballot: PublicBallot.nullable(),
});
export type VoterView = z.infer<typeof VoterView>;

/** The caller's own ballot, read with their voter cookie, so a form can be prefilled. */
export const OwnBallot = z.strictObject({
  voterId: Uuid,
  displayName: z.string(),
  votes: z.record(Uuid, Rating),
  vetoOptionId: Uuid.nullable(),
  maxPrice: PriceTier.nullable(),
  dietary: z.array(z.string()),
  note: z.string().nullable(),
  submittedAt: IsoDateTime,
});
export type OwnBallot = z.infer<typeof OwnBallot>;

/** Who is asking: only ever about the caller, from the cookies they sent. */
export const ViewerView = z.strictObject({
  isHost: z.boolean(),
  ballot: OwnBallot.nullable(),
});
export type ViewerView = z.infer<typeof ViewerView>;

// ── Result ──────────────────────────────────────────────────────────────────────

export const Rule = z.enum(['veto', 'budget', 'dietary']);
export type Rule = z.infer<typeof Rule>;

const EliminationReason = z.strictObject({
  rule: Rule,
  voterId: Uuid,
  /** "Vetoed by Sam", "Over Maya's budget", "No vegetarian options for Maya". */
  text: z.string(),
});

export const Relaxation = z.strictObject({ rule: Rule, detail: z.string() });
export type Relaxation = z.infer<typeof Relaxation>;

const Score = {
  /** Lowest single vote. */
  min: Rating,
  mean: z.number().min(-1).max(1),
  ups: z.int().min(0),
  downs: z.int().min(0),
};

const Compromise = {
  voterId: Uuid,
  /** Frozen at decision time. */
  voterName: z.string(),
  winnerVote: Rating,
  bestVote: Rating,
  gap: z.int().min(1).max(2),
};

/**
 * The engine's output (src/domain/engine.ts, EngineResult) as frozen in the result
 * table's jsonb columns, with names as they were at decision time. Parsed before it's
 * written and on every read, so a malformed row fails loudly. `scores` holds the
 * engine's ranking: every surviving option, best first.
 */
export const ResultLedger = z.strictObject({
  eliminated: z.array(
    z.strictObject({
      optionId: Uuid,
      name: z.string(),
      /** At least one: typed as a non-empty tuple, so `reasons[0]` always exists. */
      reasons: z.tuple([EliminationReason], EliminationReason),
    }),
  ),
  relaxations: z.array(Relaxation),
  compromises: z.array(z.strictObject({ ...Compromise, bestOptionId: Uuid })),
  scores: z.array(z.strictObject({ optionId: Uuid, name: z.string(), ...Score })),
});
export type ResultLedger = z.infer<typeof ResultLedger>;

export const OptionRef = z.strictObject({
  id: Uuid,
  name: z.string(),
  priceTier: PriceTier.nullable(),
});
export type OptionRef = z.infer<typeof OptionRef>;

/** The ledger with options filled in: what the result page and receipt render. */
export const ResultView = z.strictObject({
  slug: Slug,
  title: z.string(),
  decidedAt: IsoDateTime,
  voterCount: z.int().min(0),
  winner: OptionRef,
  runnerUp: OptionRef.nullable(),
  nobodyHatesIt: z.boolean(),
  /** Every surviving option, best first: the winner, the runner-up, and so on. */
  ranking: z.array(z.strictObject({ option: OptionRef, ...Score })),
  eliminated: z.array(
    z.strictObject({
      option: OptionRef,
      reasons: z.tuple([EliminationReason], EliminationReason),
    }),
  ),
  relaxations: z.array(Relaxation),
  /** Who rated another survivor higher than the winner: biggest gap first. */
  compromises: z.array(z.strictObject({ ...Compromise, bestOption: OptionRef })),
  explanation: z.string(),
  explanationSource: ExplanationSource,
  engineVersion: z.string(),
});
export type ResultView = z.infer<typeof ResultView>;

/**
 * Everything public about a decision, plus what the caller may see about themselves.
 * Votes appear only once `status` is decided, along with the frozen result.
 */
export const DecisionView = z.strictObject({
  slug: Slug,
  title: z.string(),
  category: Category,
  context: z.string().nullable(),
  status: DecisionStatus,
  deadlineAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  firstVoteAt: IsoDateTime.nullable(),
  decidedAt: IsoDateTime.nullable(),
  options: z.array(OptionView),
  voters: z.array(VoterView),
  result: ResultView.nullable(),
  viewer: ViewerView,
});
export type DecisionView = z.infer<typeof DecisionView>;
