import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Constant-time string compare that does not leak the expected length. Both sides are
 * hashed first, so a wrong guess of a different length takes the same time as a wrong
 * guess of the right length.
 */
export function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}
