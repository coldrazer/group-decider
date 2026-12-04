'use client';

import { useState } from 'react';

import type { SuggestionView } from '@/contracts';
import type { SuggestResult } from '@/lib/api-client';
import { priceLabel } from '@/lib/format';
import { useActionLock } from '@/lib/use-action-lock';

import { Button } from './ui/button';
import { ErrorState } from './ui/states';

/**
 * ✨ Suggest: a button that fetches option ideas and shows them as tappable chips that
 * pop in one after another. The server has already removed anything that breaks a known
 * limit or repeats an option, so every chip is safe to tap. `onPick` adds it (and
 * returns an error sentence if it can't); a picked chip leaves the list.
 */
export function SuggestPanel({
  request,
  onPick,
  disabledReason,
}: {
  request: () => Promise<SuggestResult>;
  onPick: (suggestion: SuggestionView) => Promise<string | null> | string | null;
  /** Why the button can't be used right now ("Add a title first"), or null. */
  disabledReason?: string | null;
}) {
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [chips, setChips] = useState<SuggestionView[] | null>(null);
  const [source, setSource] = useState<'ai' | 'defaults'>('ai');
  const [error, setError] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const lock = useActionLock();

  async function suggest() {
    if (!lock.acquire()) return;
    setLoading(true);
    setError(null);
    setPickError(null);
    const result = await request();
    setLoading(false);
    lock.release();
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setChips(result.suggestions.suggestions);
    setSource(result.suggestions.source);
  }

  async function pick(suggestion: SuggestionView) {
    if (!lock.acquire()) return; // one chip at a time, and not while fetching ideas
    setPickError(null);
    setPicking(suggestion.name);
    const problem = await onPick(suggestion);
    setPicking(null);
    lock.release();
    if (problem) setPickError(problem);
    else setChips((current) => current?.filter((chip) => chip.name !== suggestion.name) ?? null);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="soft"
          onClick={suggest}
          busy={loading}
          busyLabel="Thinking…"
          disabled={Boolean(disabledReason)}
        >
          {chips ? '✨ More ideas' : '✨ Suggest'}
        </Button>
        {disabledReason && <span className="text-sm text-muted">{disabledReason}</span>}
      </div>

      {error && <ErrorState title="No ideas this time" message={error} onRetry={suggest} />}

      {chips && chips.length > 0 && (
        <div>
          <ul aria-label="Suggested options" className="flex flex-wrap gap-2">
            {chips.map((chip, index) => (
              <li
                key={chip.name}
                className="pop max-w-full"
                style={{ '--delay': `${index * 70}ms` } as React.CSSProperties}
              >
                <button
                  type="button"
                  onClick={() => pick(chip)}
                  aria-label={`Add ${chip.name}`}
                  aria-disabled={picking !== null || undefined}
                  title={chip.why ?? chip.name}
                  className="flex min-h-12 max-w-full items-center gap-2 rounded-tile border-[1.5px] border-dashed border-accent-ink bg-surface px-4 py-2 text-left transition-colors hover:border-solid hover:bg-accent-soft"
                >
                  <span aria-hidden="true" className="font-bold text-accent-ink">
                    +
                  </span>
                  <span className="min-w-0">
                    <span className="clamp-1 font-semibold">
                      {chip.name}{' '}
                      <span className="font-medium text-muted">{priceLabel(chip.priceTier)}</span>
                    </span>
                    {chip.why && (
                      <span className="clamp-1 text-caption text-muted">{chip.why}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-caption text-muted">
            {source === 'ai'
              ? 'Ideas from AI, matched to everyone’s limits. Tap one to add it.'
              : 'Some classics that fit everyone’s limits. Tap one to add it.'}
          </p>
        </div>
      )}
      {chips && chips.length === 0 && (
        <p className="text-sm text-muted">
          Nothing new fits everyone&rsquo;s limits. Try adding one yourself.
        </p>
      )}
      {pickError && (
        <p
          role="alert"
          className="rounded-control bg-danger-soft px-4 py-3 text-sm text-danger-ink"
        >
          {pickError}
        </p>
      )}
    </div>
  );
}
