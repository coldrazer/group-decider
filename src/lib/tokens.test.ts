import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  generateSlug,
  generateToken,
  hashToken,
  isSlug,
  isTokenShaped,
  SLUG_ALPHABET,
  verifyToken,
} from './tokens';

const PEPPER = 'a-perfectly-random-32-character-pepper';

describe('tokens', () => {
  it('generates 32 random bytes as 43 base64url characters', () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(isTokenShaped(token)).toBe(true);
    expect(new Set(Array.from({ length: 200 }, generateToken)).size).toBe(200);
  });

  it('stores SHA-256(token + pepper) as lowercase hex', () => {
    const token = generateToken();
    const expected = createHash('sha256')
      .update(token + PEPPER)
      .digest('hex');
    expect(hashToken(token, PEPPER)).toBe(expected);
    expect(hashToken(token, PEPPER)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token, `${PEPPER}-rotated`)).not.toBe(expected);
  });

  it('reads the pepper from the environment by default', () => {
    const token = generateToken();
    expect(hashToken(token)).toBe(hashToken(token, process.env.TOKEN_PEPPER));
  });

  it('verifies a token against its stored hash', () => {
    const token = generateToken();
    const stored = hashToken(token, PEPPER);
    expect(verifyToken(token, stored, PEPPER)).toBe(true);
    expect(verifyToken(generateToken(), stored, PEPPER)).toBe(false);
    expect(verifyToken(token, stored, `${PEPPER}-rotated`)).toBe(false);
    expect(verifyToken('not a token', stored, PEPPER)).toBe(false);
    expect(verifyToken(token, 'not-a-hash', PEPPER)).toBe(false);
  });
});

describe('slugs', () => {
  it('uses 32 unambiguous characters: no 0/O, 1/l', () => {
    expect(SLUG_ALPHABET).toHaveLength(32);
    expect(new Set(SLUG_ALPHABET).size).toBe(32);
    for (const ambiguous of ['0', 'O', 'o', '1', 'l', 'I']) {
      expect(SLUG_ALPHABET).not.toContain(ambiguous);
    }
  });

  it('generates 8-character slugs from that alphabet', () => {
    const slugs = Array.from({ length: 2000 }, generateSlug);
    for (const slug of slugs) {
      expect(slug).toHaveLength(8);
      expect(isSlug(slug)).toBe(true);
      for (const char of slug) expect(SLUG_ALPHABET).toContain(char);
    }
    expect(new Set(slugs).size).toBe(slugs.length);
    // Every symbol shows up across 16,000 draws (each has a 1/32 chance per draw).
    expect(new Set(slugs.join(''))).toEqual(new Set(SLUG_ALPHABET));
  });

  it('rejects anything else', () => {
    for (const bad of [
      'friday2',
      'friday270',
      'FRIDAY27',
      'fr1day27',
      'olive234',
      'fri-ay27',
      '',
    ]) {
      expect(isSlug(bad)).toBe(false);
    }
    expect(isSlug('friday27')).toBe(true);
  });
});
