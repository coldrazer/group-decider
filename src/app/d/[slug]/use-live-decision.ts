'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { DecisionView } from '@/contracts';
import { getDecision } from '@/lib/api-client';
import { STALE_AFTER } from '@/lib/use-poll';

export const POLL_MS = 3000;

/**
 * The decision as the page last saw it, refreshed from GET /api/decisions/[slug] every
 * 3 s while the tab is visible, until it's decided (a frozen result never changes).
 * Polling replaces the decision, not anyone's half-filled ballot: forms keep their own
 * state. After 3 failed polls in a row `stale` is set (the page shows a banner) until a
 * poll gets through again; `retry` polls right away.
 *
 * It also checks at once when the page appears: the browser's Back button restores a
 * cached copy, which may show an open ballot for a decision that has since been decided
 * (DEBUG_LOG.md, BUG-5), and a tab coming back from the background may be just as old.
 */
export function useLiveDecision(initial: DecisionView) {
  const [decision, setDecision] = useState(initial);
  const [failures, setFailures] = useState(0);
  const [lastSuccess, setLastSuccess] = useState(() => new Date());
  const { slug } = initial;
  const decided = decision.status === 'decided';
  const stopped = useRef(false);

  const poll = useCallback(async () => {
    try {
      const next = await getDecision(slug);
      if (stopped.current) return;
      setDecision(next);
      setFailures(0);
      setLastSuccess(new Date());
    } catch {
      // Offline for a moment, or the server hiccuped: the next tick tries again.
      if (!stopped.current) setFailures((count) => count + 1);
    }
  }, [slug]);

  useEffect(() => {
    if (decided) return;
    stopped.current = false;
    const pollIfVisible = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    pollIfVisible(); // this copy of the page may be from the cache
    const timer = setInterval(pollIfVisible, POLL_MS);
    document.addEventListener('visibilitychange', pollIfVisible);
    window.addEventListener('pageshow', pollIfVisible);
    return () => {
      stopped.current = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', pollIfVisible);
      window.removeEventListener('pageshow', pollIfVisible);
    };
  }, [poll, decided]);

  return {
    decision,
    setDecision,
    stale: failures >= STALE_AFTER,
    lastSuccess,
    retry: poll,
  };
}
