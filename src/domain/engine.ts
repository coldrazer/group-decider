/**
 * The fairness engine: one pure function from ballots to a winner.
 *
 * No framework, database, clock or randomness (eslint.config.mjs enforces it for all of
 * src/domain), so the same input always gives the same result: on the server, in a test,
 * or replayed against a stored decision later.
 *
 *   1. Hard filter: vetoes, budgets and dietary conflicts knock options out.
 *   2. If nothing survives, relax dietary → budget (one tier per pass) → vetoes.
 *   3. Score the survivors; a missing vote counts as 😐.
 *   4. Winner: highest lowest-vote, then mean, then 👍 count, then earliest, then id.
 *   5. Compromise ledger: who got less than their favourite survivor, and by how much.
 */

export const ENGINE_VERSION = '1.0.0';

/** 1 👍, 0 😐, -1 👎 */
export type Rating = -1 | 0 | 1;

/** Price tiers run 1 ($) to 4 ($$$$). */
export const MAX_PRICE_TIER = 4;

export type EngineOption = {
  id: string;
  name: string;
  /** null = unknown, never knocked out on budget. */
  priceTier: number | null;
  tags: readonly string[];
  createdAt: Date;
};

export type EngineVoter = {
  id: string;
  name: string;
  /** Keyed by option id. Missing = 😐; ids that aren't options are ignored. */
  votes: Readonly<Record<string, Rating>>;
  vetoOptionId: string | null;
  maxPrice: number | null;
  dietary: readonly string[];
};

/** An option tagged with any of `blocks` is out for this need, unless it also has `unlessTag`. */
export type DietaryConflict = { readonly blocks: readonly string[]; readonly unlessTag?: string };

/** Keyed by the dietary need a voter sets. Needs without an entry block nothing. */
export type DietaryConflicts = Readonly<Record<string, DietaryConflict>>;

export type EngineInput = {
  options: readonly EngineOption[];
  voters: readonly EngineVoter[];
  dietaryConflicts: DietaryConflicts;
};

export type Rule = 'veto' | 'budget' | 'dietary';

export type EliminationReason = {
  rule: Rule;
  voterId: string;
  /** "Vetoed by Sam", "Over Maya's budget", "No vegetarian options for Maya". */
  text: string;
};

export type Elimination = { optionId: string; name: string; reasons: EliminationReason[] };

export type Relaxation = { rule: Rule; detail: string };

export type OptionScore = {
  optionId: string;
  name: string;
  /** Lowest single vote. */
  min: number;
  mean: number;
  ups: number;
  downs: number;
};

export type Compromise = {
  voterId: string;
  voterName: string;
  /** Their vote on the winner. */
  winnerVote: Rating;
  /** Their best vote among the survivors, and the highest-ranked survivor they gave it to. */
  bestVote: Rating;
  bestOptionId: string;
  /** bestVote − winnerVote: 1 or 2. */
  gap: number;
};

export type EngineResult = {
  engineVersion: typeof ENGINE_VERSION;
  winner: OptionScore;
  runnerUp: OptionScore | null;
  /** Nobody rated the winner 👎. */
  nobodyHatesIt: boolean;
  /** Every survivor, best first: the winner, the runner-up, and so on. */
  ranking: OptionScore[];
  /** Options still out once any relaxation is applied, in input order, with every reason. */
  eliminated: Elimination[];
  /** The rules that were loosened to get a survivor, in the order applied. */
  relaxations: Relaxation[];
  /** Voters who rated a survivor higher than the winner: biggest gap first, then by name. */
  compromises: Compromise[];
};

/** Input that breaks the engine's assumptions; the contracts should have stopped it earlier. */
export class EngineInputError extends Error {
  override name = 'EngineInputError';
}

type Rules = { dietary: boolean; vetoes: boolean; budgetRaise: number };

const TIERS: readonly number[] = [1, 2, 3, 4];
const RATINGS: readonly number[] = [-1, 0, 1];

// A fixed locale, so the ledger order doesn't depend on the server's.
const byName = new Intl.Collator('en');

export function decide(input: EngineInput): EngineResult {
  assertValid(input);
  const { voters } = input;

  // 1–2. Filter, loosening one rule at a time until something survives. A step is only
  // taken (and reported) when its rule is actually knocking something out.
  const rules: Rules = { dietary: true, vetoes: true, budgetRaise: 0 };
  const relaxations: Relaxation[] = [];
  let pass = applyFilter(input, rules);

  if (pass.survivors.length === 0 && knocksOut(pass.eliminated, 'dietary')) {
    rules.dietary = false;
    relaxations.push({
      rule: 'dietary',
      detail: 'Nothing passed every limit, so dietary limits were set aside.',
    });
    pass = applyFilter(input, rules);
  }
  // Ends within three passes: once every budget reaches $$$$ nothing is over it.
  while (pass.survivors.length === 0 && knocksOut(pass.eliminated, 'budget')) {
    rules.budgetRaise += 1;
    relaxations.push({ rule: 'budget', detail: budgetRaiseDetail(voters, rules.budgetRaise) });
    pass = applyFilter(input, rules);
  }
  // Dietary and budget are out of the way, so only vetoes can still be knocking everything out.
  if (pass.survivors.length === 0) {
    rules.vetoes = false;
    relaxations.push({
      rule: 'veto',
      detail: 'Every option was vetoed, so vetoes were set aside.',
    });
    pass = applyFilter(input, rules);
  }

  // 3–4. Score and rank. With every rule relaxed every option survives, so the ranking is
  // never empty.
  const ranking = pass.survivors
    .map((option): Ranked => ({ option, score: scoreOption(option, voters) }))
    .sort(compareRanked)
    .map(({ score }) => score);
  const winner = ranking[0] as OptionScore;

  // 5. Compromise ledger.
  const compromises = voters
    .map((voter): Compromise => {
      const bestVote = Math.max(
        ...ranking.map((score) => ratingOf(voter, score.optionId)),
      ) as Rating;
      const winnerVote = ratingOf(voter, winner.optionId);
      const best = ranking.find((score) => ratingOf(voter, score.optionId) === bestVote);
      return {
        voterId: voter.id,
        voterName: voter.name,
        winnerVote,
        bestVote,
        bestOptionId: (best as OptionScore).optionId,
        gap: bestVote - winnerVote,
      };
    })
    .filter((compromise) => compromise.gap > 0)
    .sort(
      (a, b) =>
        b.gap - a.gap ||
        byName.compare(a.voterName, b.voterName) ||
        compareIds(a.voterId, b.voterId),
    );

  return {
    engineVersion: ENGINE_VERSION,
    winner,
    runnerUp: ranking[1] ?? null,
    nobodyHatesIt: winner.min >= 0,
    ranking,
    eliminated: pass.eliminated,
    relaxations,
    compromises,
  };
}

/** What a candidate option has to get past: the budget and dietary limits of everyone voting. */
export type LimitVoter = { maxPrice: number | null; dietary: readonly string[] };

/**
 * The options that pass every voter's budget and dietary limit: the engine's own hard
 * filter (budget and dietary rules, no vetoes, nothing relaxed), so a suggestion can be
 * checked against the very rules Decide will apply. Order is kept.
 */
export function passesLimits<Option extends Pick<EngineOption, 'priceTier' | 'tags'>>(
  candidates: readonly Option[],
  voters: readonly LimitVoter[],
  dietaryConflicts: DietaryConflicts,
): Option[] {
  const options = candidates.map((candidate, index) => ({
    id: String(index),
    name: String(index),
    createdAt: new Date(0),
    priceTier: candidate.priceTier,
    tags: candidate.tags,
  }));
  const engineVoters = voters.map((voter, index) => ({
    id: String(index),
    name: String(index),
    votes: {},
    vetoOptionId: null,
    maxPrice: voter.maxPrice,
    dietary: voter.dietary,
  }));
  const { survivors } = applyFilter(
    { options, voters: engineVoters, dietaryConflicts },
    { dietary: true, vetoes: false, budgetRaise: 0 },
  );
  return survivors.map((survivor) => candidates[Number(survivor.id)] as Option);
}

function assertValid({ options, voters }: EngineInput): void {
  if (options.length === 0) throw new EngineInputError('decide() needs at least one option.');

  const ids = new Set<string>();
  for (const option of options) {
    if (ids.has(option.id)) throw new EngineInputError(`Option id ${option.id} appears twice.`);
    ids.add(option.id);
    if (option.priceTier !== null && !TIERS.includes(option.priceTier)) {
      throw new EngineInputError(`${option.name} has price tier ${option.priceTier}; use 1–4.`);
    }
    if (Number.isNaN(option.createdAt.getTime())) {
      throw new EngineInputError(`${option.name} has an invalid createdAt.`);
    }
  }

  for (const voter of voters) {
    if (voter.maxPrice !== null && !TIERS.includes(voter.maxPrice)) {
      throw new EngineInputError(`${voter.name} has max price ${voter.maxPrice}; use 1–4.`);
    }
    for (const id of ids) {
      const rating: number = ratingOf(voter, id);
      if (!RATINGS.includes(rating)) {
        throw new EngineInputError(`${voter.name} rated an option ${rating}; use -1, 0 or 1.`);
      }
    }
  }
}

function applyFilter(
  { options, voters, dietaryConflicts }: EngineInput,
  rules: Rules,
): { survivors: EngineOption[]; eliminated: Elimination[] } {
  const survivors: EngineOption[] = [];
  const eliminated: Elimination[] = [];

  for (const option of options) {
    const reasons: EliminationReason[] = [];
    const reason = (rule: Rule, voter: EngineVoter, text: string) =>
      reasons.push({ rule, voterId: voter.id, text });

    if (rules.vetoes) {
      for (const voter of voters) {
        if (voter.vetoOptionId === option.id) reason('veto', voter, `Vetoed by ${voter.name}`);
      }
    }
    for (const voter of voters) {
      const limit = budgetLimit(voter, rules.budgetRaise);
      if (option.priceTier !== null && limit !== null && option.priceTier > limit) {
        reason('budget', voter, `Over ${voter.name}'s budget`);
      }
    }
    if (rules.dietary) {
      for (const voter of voters) {
        for (const need of new Set(voter.dietary)) {
          // hasOwn, as in ratingOf: a need like "constructor" must not find Object.prototype's.
          const conflict = Object.hasOwn(dietaryConflicts, need) ? dietaryConflicts[need] : null;
          if (conflict && conflicts(option, conflict)) {
            reason('dietary', voter, `No ${need} options for ${voter.name}`);
          }
        }
      }
    }

    if (reasons.length === 0) survivors.push(option);
    else eliminated.push({ optionId: option.id, name: option.name, reasons });
  }

  return { survivors, eliminated };
}

function conflicts(option: EngineOption, { blocks, unlessTag }: DietaryConflict): boolean {
  const blocked = option.tags.some((tag) => blocks.includes(tag));
  return blocked && !(unlessTag !== undefined && option.tags.includes(unlessTag));
}

function knocksOut(eliminated: readonly Elimination[], rule: Rule): boolean {
  return eliminated.some(({ reasons }) => reasons.some((reason) => reason.rule === rule));
}

/** A voter's max price after `raise` relaxation passes, capped at $$$$; null = no limit. */
function budgetLimit(voter: EngineVoter, raise: number): number | null {
  return voter.maxPrice === null ? null : Math.min(voter.maxPrice + raise, MAX_PRICE_TIER);
}

/** "Nothing passed every limit, so budgets went up one tier: Maya to $$, Ana to $$$." */
function budgetRaiseDetail(voters: readonly EngineVoter[], raise: number): string {
  // Only the budgets this pass actually moved (the ones still under $$$$ before it).
  const raised = voters.flatMap((voter) => {
    const before = budgetLimit(voter, raise - 1);
    return before !== null && before < MAX_PRICE_TIER
      ? [`${voter.name} to ${'$'.repeat(before + 1)}`]
      : [];
  });
  return `Nothing passed every limit, so budgets went up one tier: ${raised.join(', ')}.`;
}

// hasOwn, not a plain lookup: an option id like "constructor" must not read Object.prototype.
function ratingOf(voter: EngineVoter, optionId: string): Rating {
  return Object.hasOwn(voter.votes, optionId) ? (voter.votes[optionId] as Rating) : 0;
}

function scoreOption(option: EngineOption, voters: readonly EngineVoter[]): OptionScore {
  const ratings = voters.map((voter) => ratingOf(voter, option.id));
  const total = ratings.reduce<number>((sum, rating) => sum + rating, 0);
  // With nobody voting every option is neutral, and the earliest one wins.
  const empty = ratings.length === 0;
  return {
    optionId: option.id,
    name: option.name,
    min: empty ? 0 : Math.min(...ratings),
    mean: empty ? 0 : total / ratings.length,
    ups: ratings.filter((rating) => rating === 1).length,
    downs: ratings.filter((rating) => rating === -1).length,
  };
}

type Ranked = { option: EngineOption; score: OptionScore };

/** Best first. A total order (option ids are unique), so input order never matters. */
function compareRanked(a: Ranked, b: Ranked): number {
  return (
    b.score.min - a.score.min ||
    b.score.mean - a.score.mean ||
    b.score.ups - a.score.ups ||
    a.option.createdAt.getTime() - b.option.createdAt.getTime() ||
    compareIds(a.option.id, b.option.id)
  );
}

/** Plain code-unit order: the same on every machine, unlike localeCompare. */
function compareIds(a: string, b: string): number {
  return Number(a > b) - Number(a < b);
}
