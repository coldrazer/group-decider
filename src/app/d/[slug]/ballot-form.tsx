'use client';

import { useRef, useState, type FormEvent } from 'react';

import {
  DIETARY,
  LIMITS,
  isDietary,
  type DecisionView,
  type Dietary,
  type OwnBallot,
  type Rating,
} from '@/contracts';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { Truncate } from '@/components/ui/truncate';
import { api } from '@/lib/api-client';
import { useActionLock } from '@/lib/use-action-lock';
import { draftFrom, isDirty, ratedCount, rollbackTaps, type Taps } from '@/lib/ballot';
import { priceLabel, tagLabel } from '@/lib/format';

import { VoterList } from './voter-list';

const RATINGS = [
  { value: 1, emoji: '👍', verb: 'Like', short: 'Like' },
  { value: 0, emoji: '😐', verb: 'Neutral on', short: 'Neutral' },
  { value: -1, emoji: '👎', verb: 'Dislike', short: 'Dislike' },
] as const satisfies readonly { value: Rating; emoji: string; verb: string; short: string }[];

const PRICES = [1, 2, 3, 4] as const;

/**
 * One voter's ballot: a card per option with 👍 😐 👎 and a 🚫 veto, "My limits", and a
 * sticky bar with the count and Submit. Starts from `initial`, the caller's own ballot
 * read with their voter cookie, so coming back to the link shows what they sent.
 *
 * Once a ballot is saved, taps on the cards save straight away (optimistically: the
 * button lights up at once, and if the save fails that tap is undone with a notice).
 * Name and limits still wait for "Update my ballot". Before the first submit nothing is
 * sent until Submit: there's no voter to save to yet.
 */
export function BallotForm({
  decision,
  initial,
  isHost,
  onClosed,
}: {
  decision: DecisionView;
  initial: OwnBallot | null;
  isHost: boolean;
  /** The server said voting has closed: the page should look again now, not in 3 s. */
  onClosed: () => void;
}) {
  const toast = useToast();
  const [saved, setSaved] = useState<OwnBallot | null>(initial);
  const [draft, setDraft] = useState(() => draftFrom(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autosaving, setAutosaving] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const submitLock = useActionLock();
  // "My limits" starts open when there are limits to show; after that it's the voter's.
  const [limitsOpenAtStart] = useState(
    () => !!initial && (initial.maxPrice !== null || initial.dietary.length > 0 || !!initial.note),
  );

  // The latest taps and server state, for saves that run after a re-render.
  const live = useRef<Taps>({ votes: draft.votes, veto: draft.veto });
  const server = useRef<OwnBallot | null>(initial);
  const sync = useRef<{ running: Promise<void> | null; again: boolean }>({
    running: null,
    again: false,
  });

  const dirty = isDirty(draft, saved);
  const optionIds = decision.options.map((option) => option.id);
  const rated = ratedCount(draft.votes, optionIds);
  const slug = decision.slug;

  function confirm(ballot: OwnBallot) {
    server.current = ballot;
    setSaved(ballot);
  }

  /** Saves the card taps on top of the last saved ballot, one request at a time. */
  function autosave() {
    if (sync.current.running) {
      sync.current.again = true;
      return;
    }
    setAutosaving(true);
    sync.current.running = (async () => {
      do {
        sync.current.again = false;
        const base = server.current;
        if (!base) break;
        const attempted = live.current;
        const result = await api.submitBallot(slug, {
          name: base.displayName,
          votes: attempted.votes,
          vetoOptionId: attempted.veto,
          maxPrice: base.maxPrice,
          dietary: base.dietary.filter(isDietary),
          note: base.note ?? undefined,
        });
        if (result.ok && result.view.viewer.ballot) {
          confirm(result.view.viewer.ballot);
        } else {
          const rolled = rollbackTaps(live.current, attempted, {
            votes: base.votes,
            veto: base.vetoOptionId,
          });
          live.current = rolled;
          setDraft((current) => ({ ...current, ...rolled }));
          if (!result.ok && result.code === 'decision_closed') onClosed();
          toast.show({
            tone: 'error',
            message: result.ok
              ? 'Couldn’t save that tap. Try again.'
              : `Couldn’t save that tap, so it’s undone. ${result.message}`,
          });
          sync.current.again = false;
        }
      } while (sync.current.again);
      sync.current.running = null;
      setAutosaving(false);
    })();
  }

  function tap(next: Taps) {
    live.current = next;
    setDraft((current) => ({ ...current, ...next }));
    if (server.current) autosave();
  }

  const rate = (optionId: string, value: Rating) => {
    const votes = { ...live.current.votes };
    if (votes[optionId] === value) delete votes[optionId];
    else votes[optionId] = value;
    tap({ votes, veto: live.current.veto });
  };
  const toggleVeto = (optionId: string) =>
    tap({ votes: live.current.votes, veto: live.current.veto === optionId ? null : optionId });

  const edit = (fields: Partial<typeof draft>) =>
    setDraft((current) => ({ ...current, ...fields }));
  const toggleDietary = (need: Dietary) =>
    edit({
      dietary: draft.dietary.includes(need)
        ? draft.dietary.filter((entry) => entry !== need)
        : [...draft.dietary, need],
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) {
      setError('Add your name so the group knows who voted.');
      nameInput.current?.focus();
      return;
    }
    if (!submitLock.acquire()) return; // a second tap before the first one's re-render
    setSaving(true);
    setError(null);
    await sync.current.running; // never race a card save that's still in flight
    const result = await api.submitBallot(slug, {
      name: draft.name,
      votes: live.current.votes,
      vetoOptionId: live.current.veto,
      maxPrice: draft.maxPrice,
      dietary: draft.dietary,
      note: draft.note || undefined,
    });
    setSaving(false);
    submitLock.release();
    if (result.ok && result.view.viewer.ballot) {
      confirm(result.view.viewer.ballot);
    } else if (!result.ok) {
      setError(result.message);
      if (result.code === 'decision_closed') onClosed();
    }
  }

  const limitsSummary = [
    draft.maxPrice ? `Up to ${priceLabel(draft.maxPrice)}` : null,
    ...draft.dietary,
  ].filter(Boolean);
  const allSaved = saved !== null && !dirty;

  return (
    <form onSubmit={submit} aria-labelledby="ballot" className="space-y-6" noValidate>
      {allSaved && !isHost && <Waiting decision={decision} />}

      <div>
        <h2 id="ballot" className="font-display text-2xl font-bold">
          Your ballot
        </h2>
        <p className="mt-1 text-sm text-muted">
          Tap how you feel about each one. Skipped counts as 😐. You get one 🚫 veto.
        </p>
      </div>

      <label className="block">
        <span className="text-sm font-semibold">Your name</span>
        <input
          ref={nameInput}
          name="name"
          required
          autoComplete="given-name"
          maxLength={LIMITS.displayName}
          value={draft.name}
          onChange={(event) => edit({ name: event.target.value })}
          placeholder="So the group knows it’s you"
          className="field mt-2"
        />
      </label>

      <ol className="space-y-4" aria-label="Options">
        {decision.options.map((option) => {
          const vetoed = draft.veto === option.id;
          return (
            <li
              key={option.id}
              data-vetoed={vetoed || undefined}
              className={`rounded-card border-[1.5px] p-4 shadow-card transition-colors duration-200 sm:p-5 ${
                vetoed ? 'border-veto bg-veto-soft' : 'border-line bg-surface'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 pt-1">
                  <h3 className="font-display text-lg leading-snug font-bold">
                    <Truncate text={option.name} className="text-left" />
                  </h3>
                  <p className="mt-0.5 text-caption text-muted">
                    {priceLabel(option.priceTier)}
                    {option.tags.length > 0 && ` · ${option.tags.map(tagLabel).join(', ')}`}
                    {option.addedBy === 'agent' && ' · ✨ suggested'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-pressed={vetoed}
                  aria-label={`Veto ${option.name}`}
                  onClick={() => toggleVeto(option.id)}
                  className="chip shrink-0 px-3 text-sm aria-pressed:border-veto aria-pressed:bg-surface aria-pressed:text-veto-ink"
                >
                  <span aria-hidden="true">🚫</span> Veto
                </button>
              </div>
              <div
                role="group"
                aria-label={`Your vote on ${option.name}`}
                className="mt-4 grid grid-cols-3 gap-2"
              >
                {RATINGS.map(({ value, emoji, verb, short }) => (
                  <button
                    key={value}
                    type="button"
                    data-rating={value}
                    aria-pressed={draft.votes[option.id] === value}
                    aria-label={`${verb} ${option.name}`}
                    onClick={() => rate(option.id, value)}
                    className="vote-btn"
                  >
                    <span aria-hidden="true" className="emoji">
                      {emoji}
                    </span>
                    <span aria-hidden="true">{short}</span>
                  </button>
                ))}
              </div>
              {vetoed && (
                <p className="mt-3 text-sm font-semibold text-veto-ink">
                  Your veto: it&rsquo;s out, unless every option ends up ruled out.
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <details open={limitsOpenAtStart} className="group card">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-card px-5 [&::-webkit-details-marker]:hidden">
          <span className="font-semibold">My limits</span>
          <span className="min-w-0 flex-1 truncate text-sm text-muted">
            {limitsSummary.length ? limitsSummary.join(' · ') : 'Budget, dietary needs'}
          </span>
          <span
            aria-hidden="true"
            className="text-muted transition-transform group-open:rotate-180"
          >
            ▾
          </span>
        </summary>
        <div className="space-y-6 px-5 pb-5">
          <fieldset>
            <legend className="text-sm font-semibold">Most you&rsquo;ll spend</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={draft.maxPrice === null}
                onClick={() => edit({ maxPrice: null })}
                className="chip"
              >
                Any
              </button>
              {PRICES.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  aria-pressed={draft.maxPrice === tier}
                  aria-label={`Up to ${priceLabel(tier)}`}
                  onClick={() => edit({ maxPrice: tier })}
                  className="chip font-mono"
                >
                  {priceLabel(tier)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold">Dietary needs</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {DIETARY.map((need) => (
                <button
                  key={need}
                  type="button"
                  aria-pressed={draft.dietary.includes(need)}
                  onClick={() => toggleDietary(need)}
                  className="chip"
                >
                  {tagLabel(need)}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={draft.dietary.length === 0}
                onClick={() => edit({ dietary: [] })}
                className="chip"
              >
                none
              </button>
            </div>
          </fieldset>

          <label className="block">
            <span className="text-sm font-semibold">Note for the host (optional)</span>
            <textarea
              name="note"
              rows={2}
              maxLength={LIMITS.note}
              value={draft.note}
              onChange={(event) => edit({ note: event.target.value })}
              className="field mt-2 resize-y"
            />
          </label>
        </div>
      </details>

      {!isHost && !allSaved && decision.voters.length > 0 && (
        <section aria-labelledby="voters" className="card p-5 sm:p-6">
          <VoterList voters={decision.voters} />
        </section>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-control bg-danger-soft px-4 py-3 font-medium text-danger-ink"
        >
          {error}
        </p>
      )}

      <div className="sticky bottom-0 z-20 -mx-4 border-t border-line bg-canvas/95 px-4 pt-3 pb-safe shadow-float backdrop-blur-md sm:mx-0 sm:rounded-card sm:border sm:px-5 sm:pb-3">
        <div className="flex items-center gap-4">
          <p role="status" className="min-w-0 shrink-0 text-sm leading-tight">
            {autosaving && !saving ? (
              <>
                <span className="font-bold">Saving…</span>
                <span className="block text-caption text-muted">
                  {rated}/{optionIds.length} rated
                </span>
              </>
            ) : allSaved ? (
              <>
                <span className="font-bold text-success-ink">You&rsquo;re in ✓</span>
                <span className="block text-caption text-muted">Taps save as you go</span>
              </>
            ) : (
              <>
                <span className="font-bold">
                  {rated}/{optionIds.length} rated
                </span>
                <span className="block text-caption text-muted">
                  {saved ? 'Unsaved changes' : 'Skipped = 😐'}
                </span>
              </>
            )}
          </p>
          <Button
            type="submit"
            variant="primary"
            busy={saving}
            busyLabel="Sending…"
            className="min-w-0 flex-1"
          >
            {saved ? 'Update my ballot' : 'Submit my ballot'}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** After voting: you're in, here's who else is, and the host decides when ready. */
function Waiting({ decision }: { decision: DecisionView }) {
  return (
    <section aria-labelledby="waiting" className="card rise overflow-hidden">
      <div className="bg-success-soft px-5 py-4 sm:px-6">
        <h2 id="waiting" className="font-display text-xl font-bold text-success-ink">
          <span aria-hidden="true">🙌 </span>You&rsquo;re in. Waiting for the host…
        </h2>
        <p className="mt-1 text-sm text-ink">
          The result appears here when they decide. You can still change your ballot below.
        </p>
      </div>
      <div className="p-5 sm:p-6">
        <VoterList voters={decision.voters} />
      </div>
    </section>
  );
}
