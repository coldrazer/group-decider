'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import { CATEGORIES, LIMITS, nameKey, type Category, type SuggestionView } from '@/contracts';
import { inferredTags } from '@/domain/suggest';
import { PriceSelect } from '@/components/price-select';
import { SuggestPanel } from '@/components/suggest-panel';
import { TagPicker } from '@/components/tag-picker';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { Truncate } from '@/components/ui/truncate';
import { api } from '@/lib/api-client';
import { categoryEmoji, categoryLabel } from '@/lib/format';
import { tagLabel } from '@/lib/option-tags';
import { useActionLock } from '@/lib/use-action-lock';

/** The title field's placeholder cycles through these, so an empty form shows what fits. */
export const TITLE_EXAMPLES = ['Friday dinner', 'Movie night', 'March trip'] as const;
const ROTATE_MS = 2600;

type Pill = {
  key: number;
  name: string;
  priceTier: number | null;
  tags: string[];
  /** Set when the pill came from a ✨ Suggest chip: its tags start as the chip's. */
  suggestion?: SuggestionView;
};

/** The placeholder of the moment; stays on the first example for reduced motion. */
function useRotatingPlaceholder(examples: readonly string[]) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setIndex((at) => (at + 1) % examples.length), ROTATE_MS);
    return () => clearInterval(timer);
  }, [examples.length]);
  return examples[index];
}

/**
 * The decision builder: posts CreateDecisionInput to POST /api/decisions (which sets the
 * host cookie), then lands on /d/[slug], where the host gets the share panel. Options are
 * pills: type one and press Enter (or Add), or tap a ✨ chip; ✕ removes one, with Undo.
 * Tags ride along, so a dietary limit can rule out an option whose name doesn't say so.
 */
export function NewDecisionForm({ defaultCategory = 'food' }: { defaultCategory?: Category }) {
  const router = useRouter();
  const toast = useToast();
  const placeholder = useRotatingPlaceholder(TITLE_EXAMPLES);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>(defaultCategory);
  const [context, setContext] = useState('');
  const [deadline, setDeadline] = useState('');
  const [pills, setPills] = useState<Pill[]>([]);
  const [draft, setDraft] = useState('');
  const [draftPrice, setDraftPrice] = useState<number | null>(null);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(0);
  const lock = useActionLock();
  const draftInput = useRef<HTMLInputElement>(null);

  const full = pills.length >= LIMITS.maxOptions;
  const isDuplicate = (name: string) => pills.some((pill) => nameKey(pill.name) === nameKey(name));

  function addPill(fields: Omit<Pill, 'key'>): string | null {
    if (!fields.name.trim()) return null;
    if (full) return `That's the most a decision can have (${LIMITS.maxOptions}).`;
    if (isDuplicate(fields.name)) return `${fields.name.trim()} is already on the list.`;
    setPills((current) => [
      ...current,
      { ...fields, name: fields.name.trim(), key: nextKey.current++ },
    ]);
    return null;
  }

  function addDraft() {
    const problem = addPill({ name: draft, priceTier: draftPrice, tags: draftTags });
    setDraftError(problem);
    if (problem) return;
    setDraft('');
    setDraftPrice(null);
    setDraftTags([]);
    draftInput.current?.focus();
  }

  function onDraftKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault(); // Enter adds the option; it doesn't create the decision
    addDraft();
  }

  function removePill(pill: Pill) {
    const at = pills.findIndex((entry) => entry.key === pill.key);
    setPills((current) => current.filter((entry) => entry.key !== pill.key));
    toast.show({
      message: `Removed ${pill.name}`,
      action: {
        label: 'Undo',
        onAction: () => {
          setPills((current) =>
            current.some((entry) => nameKey(entry.name) === nameKey(pill.name)) ||
            current.length >= LIMITS.maxOptions
              ? current
              : [...current.slice(0, at), pill, ...current.slice(at)],
          );
          draftInput.current?.focus();
        },
      },
      focusAction: true,
      returnFocus: () => draftInput.current,
    });
  }

  const setPrice = (key: number, priceTier: number | null) =>
    setPills((current) =>
      current.map((pill) => (pill.key === key ? { ...pill, priceTier } : pill)),
    );
  const setTags = (key: number, tags: string[]) =>
    setPills((current) => current.map((pill) => (pill.key === key ? { ...pill, tags } : pill)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    // A typed-but-not-added option counts: people type the last one and hit Create.
    const options = [...pills];
    if (draft.trim() && !isDuplicate(draft) && !full) {
      options.push({ key: -1, name: draft.trim(), priceTier: draftPrice, tags: draftTags });
    }
    if (options.length < LIMITS.minOptions) {
      setError(`Add at least ${LIMITS.minOptions} options, or tap ✨ Suggest.`);
      return;
    }
    // datetime-local has no zone: it means the host's own clock, so convert here.
    const deadlineAt = deadline ? new Date(deadline) : null;
    if (deadlineAt && deadlineAt.getTime() <= Date.now()) {
      setError('Pick a deadline in the future, or leave it empty.');
      return;
    }

    if (!lock.acquire()) return; // a second tap before the first one's re-render
    setError(null);
    setSaving(true);
    const result = await api.createDecision({
      title,
      category,
      context: context || undefined,
      deadlineAt: deadlineAt?.toISOString(),
      options: options.map((pill) => ({
        name: pill.name,
        priceTier: pill.priceTier,
        tags: pill.tags,
        ...(pill.suggestion && { suggested: true }),
      })),
    });
    if (!result.ok) {
      setError(result.message);
      setSaving(false);
      lock.release();
      return;
    }
    router.push(`/d/${result.view.slug}`); // stays busy (and locked) while the next page loads
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-8" noValidate>
      <label className="block">
        <span className="text-sm font-semibold">What are you deciding?</span>
        <input
          name="title"
          required
          maxLength={LIMITS.title}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          className="field mt-2 min-h-16 font-display text-2xl font-bold"
        />
      </label>

      <fieldset>
        <legend className="text-sm font-semibold">Category</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {CATEGORIES.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="category"
                value={value}
                checked={category === value}
                onChange={() => setCategory(value)}
                className="peer sr-only"
              />
              <span className="chip">
                <span aria-hidden="true">{categoryEmoji[value]}</span>
                {categoryLabel[value]}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="block">
        <span className="text-sm font-semibold">
          Where &amp; when <span className="font-normal text-muted">(optional)</span>
        </span>
        <input
          name="context"
          maxLength={LIMITS.context}
          value={context}
          onChange={(event) => setContext(event.target.value)}
          placeholder="Downtown, ~7pm"
          className="field mt-2"
        />
      </label>

      <section aria-labelledby="options-heading" className="card space-y-5 p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="options-heading" className="font-display text-xl font-bold">
            Options
          </h2>
          <p className="text-sm font-semibold text-muted" aria-live="polite">
            {pills.length} of {LIMITS.maxOptions}
          </p>
        </div>

        {pills.length === 0 ? (
          <EmptyState icon="🗳️" title="Add 2+ options or tap ✨ Suggest">
            Type one below and press Enter. Prices are optional, but they let budgets count.
          </EmptyState>
        ) : (
          <ul aria-label="Options" className="space-y-2">
            {pills.map((pill) => (
              <li
                key={pill.key}
                className="pop rounded-tile border-[1.5px] border-line bg-surface-sunken px-4 py-3"
              >
                <div className="flex min-h-11 items-center gap-2">
                  {pill.suggestion && (
                    <span aria-hidden="true" title="From ✨ Suggest">
                      ✨
                    </span>
                  )}
                  <Truncate text={pill.name} className="min-w-0 flex-1 text-left font-semibold" />
                  <PriceSelect
                    label={`Price for ${pill.name}`}
                    value={pill.priceTier}
                    onChange={(tier) => setPrice(pill.key, tier)}
                  />
                  <button
                    type="button"
                    onClick={() => removePill(pill)}
                    aria-label={`Remove ${pill.name}`}
                    className="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-surface hover:text-danger-ink"
                  >
                    <span aria-hidden="true" className="text-lg">
                      ✕
                    </span>
                  </button>
                </div>
                {[...new Set([...pill.tags, ...inferredTags(pill.name)])].length > 0 && (
                  <p className="mt-1 text-caption text-muted">
                    {[...new Set([...pill.tags, ...inferredTags(pill.name)])].map(tagLabel).join(' · ')}
                  </p>
                )}
                <div className="mt-2">
                  <TagPicker
                    compact
                    name={`Tags for ${pill.name}`}
                    value={pill.tags}
                    locked={inferredTags(pill.name)}
                    onChange={(tags) => setTags(pill.key, tags)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
        {pills.length === 1 && <p className="text-sm text-muted">One more to go.</p>}

        <div>
          <label htmlFor="new-option" className="text-sm font-semibold">
            Add an option
          </label>
          <div className="mt-2 grid grid-cols-[auto_1fr] gap-2">
            <input
              id="new-option"
              ref={draftInput}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setDraftError(null);
              }}
              onKeyDown={onDraftKey}
              maxLength={LIMITS.optionName}
              disabled={full}
              placeholder={full ? `Up to ${LIMITS.maxOptions} options` : 'Pho Saigon'}
              aria-invalid={draftError ? true : undefined}
              aria-describedby={draftError ? 'new-option-error' : undefined}
              className="field col-span-2 min-w-0"
            />
            <PriceSelect
              label="Price for the new option"
              value={draftPrice}
              onChange={setDraftPrice}
            />
            <button
              type="button"
              onClick={addDraft}
              disabled={full || !draft.trim()}
              className="btn btn-secondary"
            >
              <span aria-hidden="true">+</span> Add
            </button>
          </div>
          {draftError && (
            <p id="new-option-error" role="alert" className="mt-2 text-sm text-danger-ink">
              {draftError}
            </p>
          )}
          <div className="mt-3">
            <TagPicker
              name="Tags for the new option"
              value={draftTags}
              locked={inferredTags(draft)}
              onChange={setDraftTags}
            />
          </div>
        </div>

        <SuggestPanel
          disabledReason={title.trim() ? null : 'Add a title first.'}
          request={() =>
            api.suggestDraft({
              title,
              category,
              context: context || undefined,
              existing: [...pills.map((pill) => pill.name), draft.trim()].filter(Boolean),
            })
          }
          onPick={(suggestion) =>
            addPill({
              name: suggestion.name,
              priceTier: suggestion.priceTier,
              tags: [...suggestion.tags],
              suggestion,
            })
          }
        />
      </section>

      <details className="group rounded-tile border border-line bg-surface">
        <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-3 rounded-tile px-5 font-semibold [&::-webkit-details-marker]:hidden">
          <span>
            <span aria-hidden="true">⏰ </span>Deadline{' '}
            <span className="font-normal text-muted">(optional)</span>
          </span>
          <span
            aria-hidden="true"
            className="text-muted transition-transform group-open:rotate-180"
          >
            ▾
          </span>
        </summary>
        <div className="px-5 pb-5">
          <label className="block">
            <span className="text-sm text-muted">Voting closes on its own at this time.</span>
            <input
              type="datetime-local"
              name="deadline"
              aria-label="Deadline"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              className="field mt-2"
            />
          </label>
        </div>
      </details>

      {error && (
        <p
          role="alert"
          className="rounded-control bg-danger-soft px-4 py-3 font-medium text-danger-ink"
        >
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="primary"
        busy={saving}
        busyLabel="Creating…"
        className="w-full"
      >
        Create and get the link
      </Button>
    </form>
  );
}
