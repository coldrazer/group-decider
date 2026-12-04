import { z } from 'zod';

import { Category, cleanText, LIMITS, optionalText, PriceTier, requiredText } from './common';

/** One ✨ Suggest chip: tap it to add the option. */
export const SuggestionView = z.strictObject({
  name: z.string().min(1).max(LIMITS.optionName),
  priceTier: PriceTier,
  tags: z.array(z.string()).max(LIMITS.tagsPerOption),
  /** Why it fits, at most 12 words. null for the offline defaults. */
  why: z.string().nullable(),
});
export type SuggestionView = z.infer<typeof SuggestionView>;

/**
 * `ai`: written by the model for this decision. `defaults`: the category's starter
 * options, which is what everyone gets when AI is off, unavailable or out of quota.
 * Either way no suggestion breaks a known limit or repeats an option on the list.
 */
export const SuggestionsView = z.strictObject({
  suggestions: z.array(SuggestionView),
  source: z.enum(['ai', 'defaults']),
});
export type SuggestionsView = z.infer<typeof SuggestionsView>;

/**
 * What /new sends before a decision exists (POST /api/suggest): what the form says so
 * far. A saved decision's suggest endpoint takes no body; it reads the decision itself.
 */
export const SuggestRequestInput = z.strictObject({
  title: requiredText(LIMITS.title, 'Title'),
  category: Category,
  context: optionalText(LIMITS.context, 'Context'),
  existing: z
    .array(
      z
        .string()
        .max(LIMITS.optionName * 4)
        .transform((name) => cleanText(name)),
    )
    .max(LIMITS.maxOptions)
    .default([]),
});
export type SuggestRequestInput = z.input<typeof SuggestRequestInput>;
export type SuggestRequest = z.output<typeof SuggestRequestInput>;
