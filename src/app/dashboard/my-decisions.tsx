'use client';

import Link from 'next/link';
import { useState } from 'react';

import { DashboardView, type DashboardDecision, type TallyRow } from '@/contracts';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState, StaleBanner } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { Truncate } from '@/components/ui/truncate';
import { copyText, api } from '@/lib/api-client';
import { categoryEmoji, categoryLabel, countdown, plural, timeAgo } from '@/lib/format';
import { useActionLock } from '@/lib/use-action-lock';
import { usePoll, useServerClock } from '@/lib/use-poll';

export const DASHBOARD_POLL_MS = 5000;

const clock = (date: Date) =>
  date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

/**
 * "My decisions": the decisions this browser hosts, open ones first, each with its live
 * panel. Refreshes from GET /api/dashboard every 5 s while anything is still open; a
 * banner says so if three refreshes in a row fail.
 */
export function MyDecisions({ initial, hostLink }: { initial: DashboardView; hostLink?: string }) {
  const anyOpen = (view: DashboardView) =>
    view.decisions.some((decision) => decision.status !== 'decided');
  const [polling, setPolling] = useState(anyOpen(initial));
  const { data, setData, stale, lastSuccess, refresh } = usePoll(
    initial,
    async (signal) => {
      const query = hostLink ? `?host=${encodeURIComponent(hostLink)}` : '';
      const response = await fetch(`/api/dashboard${query}`, { cache: 'no-store', signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const view = DashboardView.parse(await response.json());
      setPolling(anyOpen(view));
      return view;
    },
    { intervalMs: DASHBOARD_POLL_MS, enabled: polling },
  );
  const now = useServerClock(data.now);

  if (data.decisions.length === 0) {
    return (
      <EmptyState
        icon="🗂️"
        title="No decisions yet — start one"
        action={
          <Link href="/new" className="btn btn-primary">
            Start a decision
          </Link>
        }
      >
        Decisions you host from this browser show up here, with who&rsquo;s voted and a live count.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      {stale && (
        <div className="sticky top-2 z-30">
          <StaleBanner since={clock(lastSuccess)} onRetry={refresh} />
        </div>
      )}
      <ul aria-label="My decisions" className="grid gap-4 lg:grid-cols-2 lg:items-start">
        {data.decisions.map((decision) => (
          <DecisionCard
            key={decision.slug}
            decision={decision}
            now={now}
            onDecided={(slug) => {
              // Show it at once, then let the next refresh fill in the winner and tally.
              setData((view) => ({
                ...view,
                decisions: view.decisions.map((entry) =>
                  entry.slug === slug ? { ...entry, status: 'deciding' } : entry,
                ),
              }));
              setPolling(true);
              void refresh();
            }}
          />
        ))}
      </ul>
    </div>
  );
}

const STATUS = {
  open: { label: 'Open', className: 'bg-success-soft text-success-ink ring-success' },
  deciding: { label: 'Deciding', className: 'bg-accent-soft text-accent-ink ring-accent-ink' },
  decided: { label: 'Decided', className: 'bg-surface-sunken text-ink ring-line-strong' },
} as const;

function DecisionCard({
  decision,
  now,
  onDecided,
}: {
  decision: DashboardDecision;
  now: Date;
  onDecided: (slug: string) => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [decideError, setDecideError] = useState<string | null>(null);
  const decideLock = useActionLock();
  const { slug, status } = decision;
  const status_ = STATUS[status];
  const headingId = `decision-${slug}`;
  const noBallots = decision.voters.length === 0;

  async function copy() {
    if (await copyText(`${window.location.origin}/d/${slug}`)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.show({
        tone: 'error',
        message: 'Couldn’t copy the link. Open the decision to share it.',
      });
    }
  }

  async function decide() {
    if (!decideLock.acquire()) return;
    setDeciding(true);
    setDecideError(null);
    const result = await api.decide(slug);
    setDeciding(false);
    decideLock.release();
    if (!result.ok) {
      setDecideError(result.message);
      return;
    }
    setConfirming(false);
    const winner = result.view.result?.winner.name;
    toast.show({ message: winner ? `Decided: ${winner} 🎉` : 'Decided.' });
    onDecided(slug);
  }

  return (
    <li
      aria-labelledby={headingId}
      data-slug={slug}
      data-status={status}
      className="card flex min-w-0 flex-col gap-4 p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-control bg-surface-sunken text-xl"
        >
          {categoryEmoji[decision.category]}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="font-display text-lg leading-snug font-bold">
            <Truncate text={decision.title} className="text-left" />
          </h2>
          <p className="mt-0.5 text-caption text-muted tabular-nums">
            <span className="sr-only">{categoryLabel[decision.category]} · </span>
            <span data-testid="voter-counts">
              {decision.voters.length} voted · {decision.joined} joined
            </span>{' '}
            · created <time dateTime={decision.createdAt}>{timeAgo(decision.createdAt, now)}</time>
          </p>
        </div>
        <span
          data-testid="status"
          className={`shrink-0 rounded-full px-3 py-1 text-caption font-bold ring-1 ${status_.className}`}
        >
          {status_.label}
        </span>
      </div>

      {decision.winner && (
        <p className="flex flex-wrap items-center gap-2 rounded-control bg-surface-sunken px-3 py-2">
          <span className="text-caption font-semibold text-muted">
            <span aria-hidden="true">🏆 </span>Winner
          </span>
          <span className="min-w-0 flex-1 font-display font-bold" data-testid="winner">
            <Truncate text={decision.winner.name} className="text-left" />
          </span>
          {decision.winner.nobodyHatesIt && (
            <span className="rounded-full bg-success-soft px-2 py-0.5 text-caption font-bold text-success-ink">
              Nobody hates it 💚
            </span>
          )}
        </p>
      )}

      {status === 'open' && <LivePanel decision={decision} now={now} />}
      {status === 'deciding' && (
        <p role="status" className="text-sm text-muted">
          Locking it in…
        </p>
      )}
      {decision.tally && <Tally decision={decision} tally={decision.tally} />}
      {status === 'decided' && (
        <dl className="grid grid-cols-4 gap-2 text-center tabular-nums">
          {(
            [
              ['Receipt views', decision.activity.receiptViewed],
              ['Shares', decision.activity.receiptShared],
              ['Downloads', decision.activity.receiptDownloaded],
              ['Started their own', decision.activity.startOwnClicked],
            ] as const
          ).map(([label, count]) => (
            <div
              key={label}
              className="flex flex-col-reverse rounded-control bg-surface-sunken px-1 py-2"
            >
              <dt className="text-caption leading-tight text-muted">{label}</dt>
              <dd className="font-display text-lg font-bold">{count}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        <Link
          href={status === 'decided' ? `/d/${slug}/result` : `/d/${slug}`}
          className="btn btn-secondary min-h-11 px-4 text-sm"
          aria-label={`Open ${decision.title}`}
        >
          Open
        </Link>
        <Button
          onClick={copy}
          className="min-h-11 px-4 text-sm"
          aria-label={`Copy link to ${decision.title}`}
        >
          {copied ? 'Copied ✓' : 'Copy link'}
        </Button>
        {status === 'open' && (
          <Button
            variant="primary"
            onClick={() => {
              setDecideError(null);
              setConfirming(true);
            }}
            disabled={noBallots}
            title={noBallots ? 'Deciding unlocks once the first ballot is in' : undefined}
            aria-label={`Decide ${decision.title}`}
            className="min-h-11 px-4 text-sm"
          >
            Decide
          </Button>
        )}
        {status === 'decided' && (
          <Link
            href={`/d/${slug}/receipt`}
            className="btn btn-secondary min-h-11 px-4 text-sm"
            aria-label={`View receipt for ${decision.title}`}
          >
            View receipt
          </Link>
        )}
      </div>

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
    </li>
  );
}

/** While voting is open: who's in, when, the deadline, and the tally kept secret. */
function LivePanel({ decision, now }: { decision: DashboardDecision; now: Date }) {
  const left = decision.deadlineAt ? countdown(decision.deadlineAt, now) : null;
  return (
    <section
      aria-label={`Live: ${decision.title}`}
      className="space-y-3 rounded-tile border border-line bg-canvas p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-caption font-bold tracking-wide text-muted uppercase">
          <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-success" />
          Live
        </h3>
        {decision.deadlineAt && (
          <p className="text-caption font-semibold tabular-nums">
            {left ? (
              <>
                Closes in <span role="timer">{left}</span>
              </>
            ) : (
              <span className="text-accent-ink">Deadline passed, closing soon</span>
            )}
          </p>
        )}
      </div>

      {decision.voters.length === 0 ? (
        <p className="text-sm text-muted">
          No ballots yet. Share the link to get the first vote in.
        </p>
      ) : (
        <ol aria-label={`Who voted on ${decision.title}`} className="divide-y divide-line text-sm">
          {decision.voters.map((voter) => (
            <li key={voter.id} className="pop flex items-start gap-2 py-1.5">
              <span
                aria-hidden="true"
                className="grid size-5 shrink-0 place-items-center rounded-full bg-success text-caption font-bold text-surface"
              >
                ✓
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {voter.displayName}
                  <span className="sr-only"> voted</span>
                </span>
                {voter.note && (
                  <span className="block text-caption break-words text-muted">
                    <span aria-hidden="true">💬 </span>
                    <span className="sr-only">Note: </span>
                    {voter.note}
                  </span>
                )}
              </span>
              <time
                dateTime={voter.submittedAt}
                className="shrink-0 text-caption text-muted tabular-nums"
              >
                {timeAgo(voter.submittedAt, now)}
              </time>
            </li>
          ))}
        </ol>
      )}

      <p className="flex items-center gap-2 rounded-control bg-surface-sunken px-3 py-2 text-caption text-muted">
        <span aria-hidden="true">🔒</span>
        Votes stay secret until you decide · {plural(decision.optionCount, 'option')}
      </p>
    </section>
  );
}

/** After deciding: how each option fared. Skipped ratings count as 😐. */
function Tally({ decision, tally }: { decision: DashboardDecision; tally: TallyRow[] }) {
  return (
    <details className="group rounded-tile border border-line">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        Votes
        <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full text-left text-sm tabular-nums">
          <caption className="sr-only">Votes on {decision.title}</caption>
          <thead>
            <tr className="text-caption text-muted">
              <th scope="col" className="py-1 pr-2 font-semibold">
                Option
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                <span aria-hidden="true">👍</span>
                <span className="sr-only">Likes</span>
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                <span aria-hidden="true">😐</span>
                <span className="sr-only">Neutral</span>
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                <span aria-hidden="true">👎</span>
                <span className="sr-only">Dislikes</span>
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                <span aria-hidden="true">🚫</span>
                <span className="sr-only">Vetoes</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {tally.map((row) => (
              <tr
                key={row.optionId}
                className={`border-t border-line ${row.name === decision.winner?.name ? 'font-bold' : ''}`}
              >
                <td className="max-w-[12rem] truncate py-1 pr-2">{row.name}</td>
                <td className="py-1 text-right">{row.up}</td>
                <td className="py-1 text-right">{row.meh}</td>
                <td className="py-1 text-right">{row.down}</td>
                <td className="py-1 text-right">{row.vetoes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
