import { z } from 'zod';

import { Category, DecisionStatus, IsoDateTime, Slug, Uuid } from './common';

/**
 * The host's dashboard (GET /api/dashboard, /dashboard): the decisions this browser
 * hosts, each with what its live panel shows, including each voter's note for the host.
 * Strict objects, like every view: a stray field such as a token hash or a voter's budget
 * makes parsing fail instead of leaking.
 */

export const DashboardVoter = z.strictObject({
  id: Uuid,
  displayName: z.string(),
  submittedAt: IsoDateTime,
  /** Their "Note for the host": only ever sent to the host (this view is host-only). */
  note: z.string().nullable(),
});
export type DashboardVoter = z.infer<typeof DashboardVoter>;

/** One option's votes. Skipped ratings count as 😐, as the engine counts them. */
export const TallyRow = z.strictObject({
  optionId: Uuid,
  name: z.string(),
  up: z.int().min(0),
  meh: z.int().min(0),
  down: z.int().min(0),
  vetoes: z.int().min(0),
});
export type TallyRow = z.infer<typeof TallyRow>;

export const DashboardDecision = z.strictObject({
  slug: Slug,
  title: z.string(),
  category: Category,
  status: DecisionStatus,
  createdAt: IsoDateTime,
  deadlineAt: IsoDateTime.nullable(),
  decidedAt: IsoDateTime.nullable(),
  optionCount: z.int().min(0),
  /** Everyone who submitted a ballot, first in first. */
  voters: z.array(DashboardVoter),
  /** People who opened the link (other than the host), at least the number who voted. */
  joined: z.int().min(0),
  winner: z.strictObject({ name: z.string(), nobodyHatesIt: z.boolean() }).nullable(),
  /** null until decided: votes stay secret while voting is open, even from the host. */
  tally: z.array(TallyRow).nullable(),
  activity: z.strictObject({
    receiptViewed: z.int().min(0),
    receiptShared: z.int().min(0),
    receiptDownloaded: z.int().min(0),
    startOwnClicked: z.int().min(0),
  }),
});
export type DashboardDecision = z.infer<typeof DashboardDecision>;

export const DashboardView = z.strictObject({
  /** Open first, then the rest; newest first within each. */
  decisions: z.array(DashboardDecision),
  /** The server's clock, so countdowns and "3 h ago" don't depend on the device's. */
  now: IsoDateTime,
});
export type DashboardView = z.infer<typeof DashboardView>;
