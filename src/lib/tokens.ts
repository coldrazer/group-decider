import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { SLUG_PATTERN } from '@/contracts/common';
import { getEnv } from '@/lib/env';

/**
 * Host and voter identity without accounts (ARCHITECTURE.md → Identity).
 *
 * A token is 32 random bytes, handed to the browser once (in an httpOnly cookie) and
 * never stored. The database keeps only SHA-256(token + TOKEN_PEPPER), so a leaked
 * database can't be replayed as cookies or used to test guessed tokens.
 */

const TOKEN_BYTES = 32;
/** 32 bytes in unpadded base64url. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** Cheap shape check before hashing anything a browser sent us. */
export function isTokenShaped(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

/** SHA-256(token + pepper) as 64 lowercase hex characters: the form stored in the database. */
export function hashToken(token: string, pepper: string = getEnv().TOKEN_PEPPER): string {
  return createHash('sha256')
    .update(token + pepper)
    .digest('hex');
}

/** Constant-time check of a presented token against a stored hash. */
export function verifyToken(
  token: string,
  storedHash: string,
  pepper: string = getEnv().TOKEN_PEPPER,
): boolean {
  if (!isTokenShaped(token) || !/^[0-9a-f]{64}$/.test(storedHash)) return false;
  return timingSafeEqual(
    Buffer.from(hashToken(token, pepper), 'hex'),
    Buffer.from(storedHash, 'hex'),
  );
}

/**
 * Slugs are 8 characters people can read aloud and retype: digits 2–9 and lowercase
 * letters without l and o, so there is no 0/O or 1/l to confuse. 32 symbols × 8
 * characters = 2^40 combinations. The database checks the same alphabet.
 */
export const SLUG_ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz';
export const SLUG_LENGTH = 8;

export function generateSlug(): string {
  // 32 symbols: the low 5 bits of each random byte pick one with no modulo bias.
  const bytes = randomBytes(SLUG_LENGTH);
  let slug = '';
  for (const byte of bytes) slug += SLUG_ALPHABET[byte & 31];
  return slug;
}

export function isSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG_PATTERN.test(value);
}
