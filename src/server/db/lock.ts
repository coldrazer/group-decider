import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

/**
 * Embedded Postgres (PGlite) can only be opened by one process at a time; a second
 * one would corrupt it. The process that opens a `file:` database writes its pid
 * here, and the db:* scripts refuse to touch a database a live process still holds.
 */
export const EMBEDDED_LOCK_FILE = 'group-decider.pid';

/** The pid of another live process holding `dataDir`, or null if it's free. */
export function embeddedDbHolder(dataDir: string): number | null {
  let pid: number;
  try {
    pid = Number.parseInt(readFileSync(path.join(dataDir, EMBEDDED_LOCK_FILE), 'utf8'), 10);
  } catch {
    return null;
  }
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return null;
  try {
    process.kill(pid, 0); // signal 0: existence check only
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM' ? pid : null;
  }
  return isZombie(pid) ? null : pid;
}

/**
 * A process that has exited but not been reaped still answers signal 0. That happens in
 * containers whose first process never reaps orphans; such a process holds nothing.
 * Linux only (/proc); elsewhere the answer is "no".
 */
function isZombie(pid: number) {
  try {
    return /^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
}

export function assertEmbeddedDbFree(dataDir: string) {
  const pid = embeddedDbHolder(dataDir);
  if (pid !== null) {
    throw new Error(
      `${path.relative(process.cwd(), dataDir)} is open in another process (pid ${pid}), ` +
        'probably `npm run dev` or `npm start`. Stop it first: embedded Postgres can only ' +
        'be opened by one process at a time.',
    );
  }
}

/** Removes the lock file if this process wrote it (called when the database is closed). */
export function releaseEmbeddedDb(dataDir: string) {
  const file = path.join(dataDir, EMBEDDED_LOCK_FILE);
  try {
    if (Number.parseInt(readFileSync(file, 'utf8'), 10) === process.pid) rmSync(file);
  } catch {
    // already gone
  }
}
