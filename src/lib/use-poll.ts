'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Consecutive failed refreshes before a panel says its numbers may be out of date. */
export const STALE_AFTER = 3;

/**
 * Data that refreshes itself: `load` runs every `intervalMs` while the tab is visible
 * and `enabled` is true. After 3 failures in a row `stale` is set (the panel shows a
 * banner) until a refresh gets through; `refresh()` tries at once and resolves to
 * whether it worked.
 */
export function usePoll<T>(
  initial: T,
  load: (signal: AbortSignal) => Promise<T>,
  { intervalMs, enabled = true }: { intervalMs: number; enabled?: boolean },
) {
  const [data, setData] = useState(initial);
  const [failures, setFailures] = useState(0);
  const [lastSuccess, setLastSuccess] = useState(() => new Date());
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const next = await loader.current(current.signal);
      if (current.signal.aborted) return false;
      setData(next);
      setFailures(0);
      setLastSuccess(new Date());
      return true;
    } catch {
      if (!current.signal.aborted) setFailures((count) => count + 1);
      return false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, intervalMs);
    return () => {
      clearInterval(timer);
      controller.current?.abort();
    };
  }, [enabled, intervalMs, refresh]);

  return { data, setData, stale: failures >= STALE_AFTER, lastSuccess, refresh };
}

/**
 * "Now" by the server's clock, ticking every second: the server sends its time with the
 * data, so countdowns and "3 h ago" are right even on a phone whose clock is off. The
 * first render uses the server time exactly, so it matches the server-rendered HTML.
 */
export function useServerClock(serverNow: string, tickMs = 1000) {
  const [now, setNow] = useState(() => new Date(serverNow));
  useEffect(() => {
    const offset = Date.parse(serverNow) - Date.now();
    const timer = setInterval(() => setNow(new Date(Date.now() + offset)), tickMs);
    return () => clearInterval(timer);
  }, [serverNow, tickMs]);
  return now;
}
