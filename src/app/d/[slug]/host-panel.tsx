'use client';

import { useRouter } from 'next/navigation';
import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';

import { LIMITS, type DecisionView, type SuggestionView } from '@/contracts';
import { inferredTags } from '@/domain/suggest';
import { PriceSelect } from '@/components/price-select';
import { SuggestPanel } from '@/components/suggest-panel';
import { TagPicker } from '@/components/tag-picker';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Truncate } from '@/components/ui/truncate';
import { api } from '@/lib/api-client';
import { priceLabel } from '@/lib/format';
import { tagLabel } from '@/lib/option-tags';
import { useActionLock } from '@/lib/use-action-lock';

import { SharePanel } from './share-panel';
import { VoterList } from './voter-list';

/**
 * What only the host sees on an open decision: the invite, the live voter list with the
 * Decide button (behind a "Lock it in?" confirmation), and the options with Add option
 * and ✨ Suggest. Decide is disabled until the first ballot is in.
 */
export function HostPanel({
  decision,
  setDecision,
}: {
  decision: DecisionView;
  setDecision: Dispatch<SetStateAction<DecisionView>>;
}) {
  const router = useRouter();
  const [optionName, setOptionName] = useState('');
  const [optionPrice, setOptionPrice] = useState<number | null>(null);
  const [optionTags, setOptionTags] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [optionError, setOptionError] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const addLock = useActionLock();
  const decideLock = useActionLock();

  const full = decision.options.length >= LIMITS.maxOptions;
  const noBallots = decision.voters.length === 0;

  async function addOption(event: FormEvent) {
    event.preventDefault();
    if (!optionName.trim() || !addLock.acquire()) return;
    setAdding(true);
    setOptionError(null);
    const result = await api.addOption(decision.slug, {
      name: optionName,
      priceTier: optionPrice,
      tags: optionTags,
    });
    setAdding(false);
    addLock.release();
    if (result.ok) {
      setDecision(result.view);
      setOptionName('');
      setOptionPrice(null);
      setOptionTags([]);
    } else {
      setOptionError(result.message);
    }
  }

  /** A chip is added through the same endpoint as a typed option, marked as the agent's. */
  async function addSuggestion(suggestion: SuggestionView): Promise<string | null> {
    const result = await api.addOption(decision.slug, {
      name: suggestion.name,
      priceTier: suggestion.priceTier,
      tags: suggestion.tags,
      suggested: true,
    });
    if (!result.ok) return result.message;
    setDecision(result.view);
    return null;
  }

  async function decide() {
    if (!decideLock.acquire()) return;
    setDeciding(true);
    setDecideError(null);
    const result = await api.decide(decision.slug);
    if (result.ok) {
      router.push(`/d/${decision.slug}/result`); // stays "deciding" (and locked) while it loads
      return;
    }
    setDecideError(result.message);
    setDeciding(false);
    decideLock.release();
  }

  return (
    <div className="space-y-6">
      <SharePanel slug={decision.slug} title={decision.title} />

      <section aria-labelledby="voters" className="card space-y-5 p-5 sm:p-6">
        <VoterList voters={decision.voters} />
        <Button
          variant="primary"
          onClick={() => {
            setDecideError(null);
            setConfirming(true);
          }}
          disabled={noBallots}
          className="w-full"
        >
          Decide
        </Button>
        <p className="text-center text-sm text-muted">
          {noBallots
            ? 'Deciding unlocks once the first ballot is in.'
            : 'Decide whenever you’re ready. Everyone sees the result at once.'}
        </p>
      </section>

      <ConfirmDialog
        open={confirming}
        title="Lock it in?"
        body="Voting closes for everyone."
        confirmLabel="Lock it in"
        cancelLabel="Not yet"
        busy={deciding}
        busyLabel="Deciding…"
        error={decideError}
        onConfirm={decide}
        onCancel={() => setConfirming(false)}
      />

      <section aria-labelledby="manage" className="card space-y-5 p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="manage" className="font-display text-xl font-bold">
            Options
          </h2>
          <p className="text-sm font-semibold text-muted">
            {decision.options.length} of {LIMITS.maxOptions}
          </p>
        </div>
        <ul className="flex flex-wrap gap-2" aria-label="Current options">
          {decision.options.map((option) => (
            <li
              key={option.id}
              className="flex max-w-full items-center gap-2 rounded-full border border-line bg-surface-sunken px-4 py-2 text-sm"
            >
              {option.addedBy === 'agent' && <span aria-hidden="true">✨</span>}
              <Truncate text={option.name} className="min-w-0 font-semibold" />
              <span className="shrink-0 font-mono text-caption text-muted">
                {option.priceTier ? priceLabel(option.priceTier) : '?'}
              </span>
              {option.tags.length > 0 && (
                <span className="shrink-0 text-caption text-muted">
                  {option.tags.map(tagLabel).join(', ')}
                </span>
              )}
            </li>
          ))}
        </ul>

        <form onSubmit={addOption} aria-label="Add option">
          <label htmlFor="add-option" className="text-sm font-semibold">
            Add an option
          </label>
          <div className="mt-2 grid grid-cols-[auto_1fr] gap-2">
            <input
              id="add-option"
              name="newOption"
              value={optionName}
              onChange={(event) => setOptionName(event.target.value)}
              maxLength={LIMITS.optionName}
              disabled={full}
              placeholder={full ? `Up to ${LIMITS.maxOptions} options` : 'Another place or idea'}
              className="field col-span-2 min-w-0"
            />
            <PriceSelect label="New option price" value={optionPrice} onChange={setOptionPrice} />
            <Button
              type="submit"
              busy={adding}
              busyLabel="Adding…"
              disabled={full || !optionName.trim()}
            >
              Add option
            </Button>
          </div>
          <div className="mt-3">
            <TagPicker
              name="Tags for the new option"
              value={optionTags}
              locked={inferredTags(optionName)}
              onChange={setOptionTags}
            />
          </div>
          {optionError && (
            <p role="alert" className="mt-2 text-sm text-danger-ink">
              {optionError}
            </p>
          )}
        </form>

        {!full && (
          <SuggestPanel request={() => api.suggestFor(decision.slug)} onPick={addSuggestion} />
        )}
      </section>
    </div>
  );
}
