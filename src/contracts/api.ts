import { z } from 'zod';

/**
 * The JSON API's own contracts (route handlers under src/app/api/decisions). Request
 * bodies reuse the input schemas in decision.ts and ballot.ts; successful responses are
 * a DecisionView (views.ts).
 */

/** Every error the API returns, with its HTTP status. */
export const API_ERRORS = {
  invalid_json: 400,
  invalid_input: 400,
  unknown_option: 400,
  forbidden: 403,
  not_found: 404,
  decision_closed: 409,
  duplicate_option: 409,
  too_many_options: 409,
  too_many_voters: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal: 500,
} as const;
export type ApiErrorCode = keyof typeof API_ERRORS;
export const ApiErrorCode = z.enum(Object.keys(API_ERRORS) as [ApiErrorCode, ...ApiErrorCode[]]);

/** `{ error: { code, message } }`, plus the failing fields for `invalid_input`. */
export const ApiError = z.strictObject({
  error: z.strictObject({
    code: ApiErrorCode,
    /** One plain sentence, safe to show as-is. */
    message: z.string(),
    issues: z.array(z.strictObject({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** The only events a browser may log; the rest are written by the server itself. */
export const TRACKED_EVENTS = [
  'ballot_opened',
  'receipt_viewed',
  'receipt_shared',
  'receipt_downloaded',
  'start_own_clicked',
] as const;

export const ShareChannel = z.enum(['copy', 'native_share']);
export type ShareChannel = z.infer<typeof ShareChannel>;

export const TrackEventInput = z
  .strictObject({
    kind: z.enum(TRACKED_EVENTS),
    /** How the receipt was shared; only for receipt_shared. */
    channel: ShareChannel.optional(),
  })
  .refine((event) => event.channel === undefined || event.kind === 'receipt_shared', {
    path: ['channel'],
    message: 'Only receipt_shared takes a channel',
  });
export type TrackEventInput = z.input<typeof TrackEventInput>;
export type TrackEvent = z.output<typeof TrackEventInput>;

/** Decide takes no input; an empty body or `{}` both work. */
export const DecideInput = z.strictObject({});
export type DecideInput = z.input<typeof DecideInput>;
