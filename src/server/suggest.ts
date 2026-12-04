import { LIMITS, type SuggestionsView, type SuggestRequest } from '@/contracts';
import type { PrismaClient } from '@/generated/prisma/client';
import {
  aiEnabled,
  fallbackSuggestions,
  suggestOptions,
  type SuggestContext,
  type Suggestion,
} from '@/lib/ai';
import { loadKnowledge } from '@/lib/ai/kb';
import { hashToken, verifyToken } from '@/lib/tokens';

import { normalizeSlug } from './decisions';
import { ApiProblem, decisionClosed, notFound } from './errors';

/**
 * ✨ Suggest: option ideas for a decision. A model writes them when it can; otherwise
 * (AI off, quota spent, provider down, answer unusable) four of the category's starter
 * options do. Both go through the engine's hard filter, so a suggestion never breaks a
 * limit someone has already set, and never repeats an option on the list.
 */

/** Takes one of the decision's suggest calls, atomically. False once all are spent. */
export async function claimSuggestCall(db: PrismaClient, decisionId: string): Promise<boolean> {
  const rows = await db.$queryRaw<unknown[]>`
    UPDATE decision SET ai_suggest_calls = ai_suggest_calls + 1
    WHERE id = ${decisionId}::uuid AND ai_suggest_calls < ${LIMITS.aiSuggestCalls}
    RETURNING 1`;
  return rows.length > 0;
}

type Deps = { ask?: typeof suggestOptions; random?: () => number };

/** Model ideas if `useAi` and they come back usable, else the category defaults. */
export async function suggestFor(
  ctx: SuggestContext,
  useAi: boolean,
  { ask = suggestOptions, random }: Deps = {},
): Promise<SuggestionsView> {
  if (useAi) {
    const fromModel = await ask(ctx);
    if (fromModel) return { suggestions: fromModel.map(toView), source: 'ai' };
  }
  let defaults: Suggestion[] = [];
  try {
    defaults = fallbackSuggestions(loadKnowledge().defaults[ctx.category], ctx, { random });
  } catch (error) {
    console.error('[ai] category defaults unavailable:', error);
  }
  return { suggestions: defaults.map(toView), source: 'defaults' };
}

const toView = ({ name, priceTier, tags, why }: Suggestion) => ({ name, priceTier, tags, why });

/**
 * For the host or anyone who has voted (the same people who may add an option). Spends
 * one of the decision's five AI calls; once they're gone, or with AI off, the answer is
 * the defaults and costs nothing.
 */
export async function suggestForDecision(
  db: PrismaClient,
  slug: string,
  tokens: { hostToken: string | null; voterToken: string | null },
  deps: Deps & { enabled?: () => boolean } = {},
): Promise<SuggestionsView> {
  const normalized = normalizeSlug(slug);
  if (!normalized) throw notFound();
  const decision = await db.decision.findUnique({
    where: { slug: normalized },
    select: {
      id: true,
      title: true,
      category: true,
      context: true,
      status: true,
      hostTokenHash: true,
      options: { select: { name: true } },
      voters: { select: { voterTokenHash: true, maxPrice: true, dietary: true } },
    },
  });
  if (!decision) throw notFound();

  const host = tokens.hostToken !== null && verifyToken(tokens.hostToken, decision.hostTokenHash);
  const voterHash = tokens.voterToken ? hashToken(tokens.voterToken) : null;
  const voter = decision.voters.some((candidate) => candidate.voterTokenHash === voterHash);
  if (!host && !voter) {
    throw new ApiProblem(
      'forbidden',
      'Only the host or someone who has voted can ask for suggestions.',
    );
  }
  if (decision.status !== 'open') throw decisionClosed();

  const enabled = (deps.enabled ?? aiEnabled)();
  const useAi = enabled && (await claimSuggestCall(db, decision.id));
  return suggestFor(
    {
      title: decision.title,
      category: decision.category,
      context: decision.context,
      existing: decision.options.map((option) => option.name),
      voters: decision.voters.map(({ maxPrice, dietary }) => ({ maxPrice, dietary })),
    },
    useAi,
    deps,
  );
}

/** For /new, before a decision exists: no voters yet, so no limits, and no decision to charge. */
export async function suggestForDraft(
  input: SuggestRequest,
  useAi: boolean,
  deps: Deps = {},
): Promise<SuggestionsView> {
  return suggestFor(
    {
      title: input.title,
      category: input.category,
      context: input.context,
      existing: input.existing,
      voters: [],
    },
    useAi,
    deps,
  );
}
