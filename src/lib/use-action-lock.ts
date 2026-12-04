'use client';

import { useMemo, useRef } from 'react';

/**
 * A lock for "one request at a time" buttons. React state updates land a render later, so
 * two taps in quick succession can both see `busy === false` and both send (two voters
 * named Sam, two decisions: DEBUG_LOG.md, BUG-3). A ref is updated at once, so the second
 * tap finds the lock taken.
 *
 *   const lock = useActionLock();
 *   async function submit() {
 *     if (!lock.acquire()) return;
 *     try { … } finally { lock.release(); }
 *   }
 */
export function useActionLock() {
  const locked = useRef(false);
  return useMemo(
    () => ({
      /** Takes the lock; false if it was already taken (then do nothing). */
      acquire() {
        if (locked.current) return false;
        locked.current = true;
        return true;
      },
      release() {
        locked.current = false;
      },
    }),
    [],
  );
}
