import type { ApiErrorCode } from '@/contracts';

/**
 * An expected failure with a code from the API contract (src/contracts/api.ts). Thrown
 * by the write side; route handlers turn it into `{ error: { code, message } }` with
 * the code's HTTP status. Messages are plain sentences, safe to show to anyone.
 */
export class ApiProblem extends Error {
  override name = 'ApiProblem';

  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly issues?: { path: string; message: string }[],
    /** For `rate_limited`: seconds until a retry can succeed (the Retry-After header). */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

/** A deadline must be in the future and within a year: one already past would be decided at once. */
export const MAX_DEADLINE_MS = 365 * 24 * 60 * 60 * 1000;

export const notFound = () => new ApiProblem('not_found', 'There is no decision at this link.');

export const decisionClosed = () =>
  new ApiProblem('decision_closed', 'This decision has been made, so it can no longer change.');
