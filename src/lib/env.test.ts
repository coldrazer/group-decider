import { describe, expect, it } from 'vitest';

import { EnvError, parseEnv, withLocalDefaults } from './env';

const PEPPER = 'a-perfectly-random-32-character-pepper';

describe('parseEnv', () => {
  it('accepts a Postgres URL and defaults NODE_ENV', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgres://u:p@localhost:5432/group_decider',
      TOKEN_PEPPER: PEPPER,
    });
    expect(env).toEqual({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://u:p@localhost:5432/group_decider',
      TOKEN_PEPPER: PEPPER,
      TRUST_PROXY_HOPS: 1,
      RATE_LIMIT_SCALE: 1,
      AI_DAILY_CALL_LIMIT: 1000,
      AI_PRICE_INPUT_PER_MTOK: 3,
      AI_PRICE_OUTPUT_PER_MTOK: 15,
    });
  });

  it('accepts embedded targets', () => {
    expect(
      parseEnv({ DATABASE_URL: 'file:./data/pglite', TOKEN_PEPPER: PEPPER }).DATABASE_URL,
    ).toBe('file:./data/pglite');
    expect(parseEnv({ DATABASE_URL: 'memory:', TOKEN_PEPPER: PEPPER }).DATABASE_URL).toBe(
      'memory:',
    );
  });

  it('fails with a readable message when DATABASE_URL is missing', () => {
    let caught: unknown;
    try {
      parseEnv({ TOKEN_PEPPER: PEPPER });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvError);
    const { message, problems } = caught as EnvError;
    expect(problems).toEqual([expect.stringMatching(/^DATABASE_URL is missing\. Set it to/)]);
    expect(message).toContain("Group Decider can't start");
    expect(message).toContain('.env.example');
  });

  it('treats a blank value as missing', () => {
    expect(() => parseEnv({ DATABASE_URL: '   ', TOKEN_PEPPER: PEPPER })).toThrow(
      /DATABASE_URL is missing/,
    );
  });

  it('rejects a database URL it cannot use', () => {
    expect(() => parseEnv({ DATABASE_URL: 'mysql://localhost/app', TOKEN_PEPPER: PEPPER })).toThrow(
      /DATABASE_URL uses an unsupported scheme "mysql:"/,
    );
    expect(() => parseEnv({ DATABASE_URL: 'postgres://localhost', TOKEN_PEPPER: PEPPER })).toThrow(
      /DATABASE_URL is missing a database name/,
    );
  });

  it('lists every problem at once', () => {
    expect(() => parseEnv({ NODE_ENV: 'staging', APP_URL: 'ftp://example.com' })).toThrow(
      expect.objectContaining({
        problems: expect.arrayContaining([
          expect.stringMatching(/^NODE_ENV /),
          expect.stringMatching(/^DATABASE_URL is missing/),
          expect.stringMatching(/^TOKEN_PEPPER is missing\. Set it to a long random secret/),
          expect.stringMatching(/^APP_URL must be an http\(s\) URL/),
        ]),
      }),
    );
  });

  it('accepts an optional APP_URL', () => {
    const env = parseEnv({
      DATABASE_URL: 'memory:',
      TOKEN_PEPPER: PEPPER,
      APP_URL: 'https://decide.example.com',
    });
    expect(env.APP_URL).toBe('https://decide.example.com');
  });

  it('requires a TOKEN_PEPPER of at least 32 characters', () => {
    expect(() => parseEnv({ DATABASE_URL: 'memory:' })).toThrow(/TOKEN_PEPPER is missing/);
    expect(() => parseEnv({ DATABASE_URL: 'memory:', TOKEN_PEPPER: 'short' })).toThrow(
      /TOKEN_PEPPER is too short/,
    );
  });

  it('refuses the committed placeholder peppers in production only', () => {
    const committed = 'dev-only-pepper-not-a-secret-do-not-use-in-production';
    expect(parseEnv({ DATABASE_URL: 'memory:', TOKEN_PEPPER: committed }).TOKEN_PEPPER).toBe(
      committed,
    );
    expect(() =>
      parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'memory:', TOKEN_PEPPER: committed }),
    ).toThrow(/TOKEN_PEPPER is a public placeholder/);
    expect(
      parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'memory:', TOKEN_PEPPER: PEPPER }).NODE_ENV,
    ).toBe('production');
  });

  it('fills public defaults for absent settings, per mode, but never a production pepper', () => {
    expect(parseEnv(withLocalDefaults({ NODE_ENV: 'development' }))).toMatchObject({
      DATABASE_URL: 'file:./data/pglite-dev',
    });
    expect(parseEnv(withLocalDefaults({ NODE_ENV: 'test' })).DATABASE_URL).toBe('memory:');
    const production = withLocalDefaults({ NODE_ENV: 'production' });
    expect(production.DATABASE_URL).toBe('file:./data/pglite');
    expect(production.TOKEN_PEPPER).toBeUndefined();
    expect(() => parseEnv(withLocalDefaults({ NODE_ENV: 'production' }))).toThrow(
      /TOKEN_PEPPER is missing/,
    );
    // Present but blank is still missing: a default never hides a misconfiguration.
    expect(() =>
      parseEnv(withLocalDefaults({ NODE_ENV: 'development', DATABASE_URL: ' ' })),
    ).toThrow(/DATABASE_URL is missing/);
  });
});
