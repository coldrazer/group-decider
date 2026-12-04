'use client';

import { useEffect, useState } from 'react';

import type { ExplanationSource } from '@/contracts';
import { Spinner } from '@/components/ui/button';
import { getDecision } from '@/lib/api-client';

const POLL_MS = 1500;

/**
 * The explanation under the winner. Decide returns with the template text at once and a
 * model may write a better version afterwards, so while that's possible this asks the
 * API again every 1.5 s, for as long as the verdict could still land (`waitMs`, from the
 * server: the adapter's worst case after Decide), and swaps the text in when it lands. If
 * it never does, the template simply stays.
 */
export function Explanation({
  slug,
  text,
  source,
  engineVersion,
  waitMs,
}: {
  slug: string;
  text: string;
  source: ExplanationSource;
  engineVersion: string;
  /** How much longer the AI text could still land (agentTextWaitMs); 0 = don't wait. */
  waitMs: number;
}) {
  const [current, setCurrent] = useState({ text, source });
  const [waiting, setWaiting] = useState(waitMs > 0 && source !== 'agent');

  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const finish = () => {
      stopped = true;
      setWaiting(false);
    };
    const poll = async () => {
      try {
        const { result } = await getDecision(slug);
        if (!stopped && result?.explanationSource === 'agent') {
          setCurrent({ text: result.explanation, source: 'agent' });
          finish();
        }
      } catch {
        // Offline for a moment: the next tick tries again.
      }
    };
    const timer = setInterval(() => void poll(), POLL_MS);
    const giveUp = setTimeout(finish, waitMs);
    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(giveUp);
    };
  }, [slug, waiting, waitMs]);

  return (
    <figure>
      <figcaption className="font-mono text-caption font-bold tracking-[0.18em] text-muted uppercase">
        Why it won
      </figcaption>
      <blockquote
        data-testid="explanation"
        data-explanation-source={current.source}
        className="mt-3 font-display text-xl leading-snug font-medium text-pretty"
      >
        &ldquo;{current.text}&rdquo;
      </blockquote>
      <p aria-live="polite" className="mt-3 flex items-center gap-2 text-caption text-muted">
        {waiting ? (
          <>
            <Spinner className="size-3" /> Polishing the wording…
          </>
        ) : (
          `${current.source === 'agent' ? '✨ Written by AI' : 'Written from a template'} · the pick itself came from the rules, engine ${engineVersion}`
        )}
      </p>
    </figure>
  );
}
