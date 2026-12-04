import { afterEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/lib/db';

import { bootServer, shouldSeedDemoData } from './boot';

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeDb();
});

describe('bootServer', () => {
  it('stops the server with a clear message when DATABASE_URL is missing', async () => {
    vi.stubEnv('DATABASE_URL', '');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exit = vi.fn();

    await bootServer({ exit });

    expect(exit).toHaveBeenCalledWith(1);
    const printed = error.mock.calls.flat().join('\n');
    expect(printed).toContain("Group Decider can't start");
    expect(printed).toContain('DATABASE_URL is missing');
  });

  it('stops the server when TOKEN_PEPPER is missing', async () => {
    vi.stubEnv('TOKEN_PEPPER', '');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exit = vi.fn();

    await bootServer({ exit });

    expect(exit).toHaveBeenCalledWith(1);
    expect(error.mock.calls.flat().join('\n')).toContain('TOKEN_PEPPER is missing');
  });

  // One embedded database for this file: each instance costs a few hundred MB.
  it('opens, migrates and seeds a brand-new development database', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DATABASE_URL', 'memory:');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const exit = vi.fn();

    await bootServer({ exit });

    expect(exit).not.toHaveBeenCalled();
    const printed = info.mock.calls.flat().join('\n');
    expect(printed).toContain('database ready: embedded (in-memory) (development)');
    expect(printed).toContain('applied migrations: 20261202000000_init');
    expect(printed).toContain('seeded the new dev database');
    expect(await getDb().decision.count()).toBe(3);
  });

  it('seeds demo data only into a development database it just created', () => {
    const all = ['0001_init', '0002_more'];
    expect(shouldSeedDemoData('development', all, 2)).toBe(true);
    expect(shouldSeedDemoData('development', ['0002_more'], 2)).toBe(false);
    expect(shouldSeedDemoData('development', [], 2)).toBe(false);
    expect(shouldSeedDemoData('production', all, 2)).toBe(false);
    expect(shouldSeedDemoData('test', all, 2)).toBe(false);
  });

  it('keeps running when the database is unreachable', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://gd:pw@127.0.0.1:1/group_decider');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exit = vi.fn();

    await bootServer({ exit });

    expect(exit).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('database unavailable'));
  });
});
