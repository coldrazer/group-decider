import { z } from 'zod';

import {
  Dietary,
  LIMITS,
  optionalText,
  PriceTier,
  Rating,
  requiredText,
  uniqueList,
  Uuid,
} from './common';

/**
 * One voter's ballot. Options left out of `votes` count as 😐. Whether the option ids
 * belong to the decision is checked on the server, against the database.
 */
export const SubmitBallotInput = z.strictObject({
  name: requiredText(LIMITS.displayName, 'Name'),
  /** At most one rating per option, and a decision has at most LIMITS.maxOptions. */
  votes: z
    .record(Uuid, Rating)
    .refine(
      (votes) => Object.keys(votes).length <= LIMITS.maxOptions,
      `Rate at most ${LIMITS.maxOptions} options`,
    ),
  vetoOptionId: Uuid.nullable().default(null),
  maxPrice: PriceTier.nullable().default(null),
  dietary: z.array(Dietary).default([]).transform(uniqueList),
  note: optionalText(LIMITS.note, 'Note'),
});
export type SubmitBallotInput = z.input<typeof SubmitBallotInput>;
export type SubmitBallot = z.output<typeof SubmitBallotInput>;
