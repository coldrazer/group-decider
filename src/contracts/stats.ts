import { z } from 'zod';

/**
 * The global stats (src/lib/stats.ts): what GET /api/stats returns and the stats page
 * renders. Numbers only; `tiles` are the same numbers as display strings, made once on
 * the server so the page and `npm run stats` print identical text.
 */

export const Ratio = z.strictObject({
  count: z.int().min(0),
  of: z.int().min(0),
  /** count / of, or null when there's nothing to divide by. */
  rate: z.number().min(0).max(1).nullable(),
});
export type Ratio = z.infer<typeof Ratio>;

export const StatsView = z.strictObject({
  /** Start of the window: midnight UTC, six days before `to`'s day. */
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  /** Decisions created in the window (the cohort every other number is about). */
  created: z.int().min(0),
  /** Of those, decided by `to`. */
  decided: z.int().min(0),
  medianVoters: z.number().min(0).nullable(),
  /** first ballot → Decide, over the cohort's decided decisions. */
  medianDecidedInSeconds: z.number().min(0).nullable(),
  /** Decided decisions whose receipt was shared or downloaded at least once. */
  receiptShareRate: Ratio,
  /** "Start your own" taps that became a decision from the same browser within 30 min. */
  viralLoopRate: Ratio,
  /** Decided decisions whose winner nobody rated 👎. */
  nobodyHatesItRate: Ratio,
  /** Decisions created per UTC day, oldest first; always 7 entries. */
  perDay: z.array(z.strictObject({ day: z.iso.date(), created: z.int().min(0) })).length(7),
});
export type StatsView = z.infer<typeof StatsView>;

export const StatTile = z.strictObject({
  key: z.enum(['created', 'voters', 'decidedIn', 'shareRate', 'viralLoop', 'nobodyHatesIt']),
  label: z.string(),
  value: z.string(),
  detail: z.string(),
});
export type StatTile = z.infer<typeof StatTile>;

export const StatsResponse = z.strictObject({ stats: StatsView, tiles: z.array(StatTile) });
export type StatsResponse = z.infer<typeof StatsResponse>;
