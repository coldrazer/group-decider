import { z } from 'zod';

import {
  Category,
  IsoDateTime,
  LIMITS,
  optionalText,
  PriceTier,
  nameKey,
  requiredText,
  Tag,
  uniqueList,
} from './common';

/** One option, as the host (or ✨ Suggest, or a voter) adds it. */
export const AddOptionInput = z.strictObject({
  name: requiredText(LIMITS.optionName, 'Option name'),
  priceTier: PriceTier.nullable().default(null),
  tags: z.array(Tag).max(LIMITS.tagsPerOption).default([]).transform(uniqueList),
  /** Taken from a ✨ Suggest chip: stored as added by the agent. Provenance only. */
  suggested: z.boolean().optional(),
});
export type AddOptionInput = z.input<typeof AddOptionInput>;
export type AddOption = z.output<typeof AddOptionInput>;

export const CreateDecisionInput = z.strictObject({
  title: requiredText(LIMITS.title, 'Title'),
  category: Category,
  context: optionalText(LIMITS.context, 'Context'),
  deadlineAt: IsoDateTime.nullable().default(null),
  options: z
    .array(AddOptionInput)
    .min(LIMITS.minOptions, `Add at least ${LIMITS.minOptions} options`)
    .max(LIMITS.maxOptions, `Add at most ${LIMITS.maxOptions} options`)
    .superRefine((options, ctx) => {
      const seen = new Set<string>();
      options.forEach((option, index) => {
        const key = nameKey(option.name);
        if (seen.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'name'],
            message: `"${option.name}" is already on the list`,
          });
        }
        seen.add(key);
      });
    }),
});
export type CreateDecisionInput = z.input<typeof CreateDecisionInput>;
export type CreateDecision = z.output<typeof CreateDecisionInput>;
