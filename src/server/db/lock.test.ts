import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { EMBEDDED_LOCK_FILE, assertEmbeddedDbFree, embeddedDbHolder } from './lock';

let dir: string;
const lockWith = (content: string) => {
  dir = mkdtempSync(path.join(tmpdir(), 'gd-lock-'));
  writeFileSync(path.join(dir, EMBEDDED_LOCK_FILE), content);
  return dir;
};
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('embedded database lock', () => {
  it('a live process holds it', () => {
    const held = lockWith(String(process.ppid));
    expect(embeddedDbHolder(held)).toBe(process.ppid);
    expect(() => assertEmbeddedDbFree(held)).toThrow(/is open in another process/);
  });

  it('a process that is gone, this process, or a broken file holds nothing', () => {
    // PIDs never reach 2^22 on Linux (pid_max ≤ 4194304).
    expect(embeddedDbHolder(lockWith('4194305'))).toBeNull();
    rmSync(dir, { recursive: true });
    expect(embeddedDbHolder(lockWith(String(process.pid)))).toBeNull();
    rmSync(dir, { recursive: true });
    expect(embeddedDbHolder(lockWith('not a pid'))).toBeNull();
    rmSync(dir, { recursive: true });
    dir = mkdtempSync(path.join(tmpdir(), 'gd-lock-')); // no lock file at all
    expect(embeddedDbHolder(dir)).toBeNull();
  });
});
