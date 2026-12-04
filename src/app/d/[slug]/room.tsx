'use client';

import Link from 'next/link';
import { useEffect } from 'react';

import type { DecisionView } from '@/contracts';
import { StaleBanner } from '@/components/ui/states';
import { trackEvent } from '@/lib/api-client';

import { BallotForm } from './ballot-form';
import { HostPanel } from './host-panel';
import { useLiveDecision } from './use-live-decision';

const clock = (date: Date) =>
  date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

/**
 * The open decision: ballot for everyone, plus the host's panel for the host. It polls
 * the API, so voters appear on everyone's list as they vote and the page notices when
 * the host decides. If polling keeps failing, a banner says the page may be stale.
 */
export function DecisionRoom({ initial }: { initial: DecisionView }) {
  const { decision, setDecision, stale, lastSuccess, retry } = useLiveDecision(initial);
  const { viewer } = initial; // who is looking never changes while the page is open

  // "Joined" on the host's dashboard: someone other than the host opened the link.
  useEffect(() => {
    if (!viewer.isHost) trackEvent(initial.slug, { kind: 'ballot_opened' });
  }, [initial.slug, viewer.isHost]);

  const banner = stale && (
    <div className="sticky top-2 z-30">
      <StaleBanner since={clock(lastSuccess)} onRetry={retry} />
    </div>
  );

  if (decision.status !== 'open') {
    return (
      <div className="mt-8 space-y-4">
        {banner}
        <ClosedCard decision={decision} />
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-8">
      {banner}
      {viewer.isHost && <HostPanel decision={decision} setDecision={setDecision} />}
      <BallotForm
        decision={decision}
        initial={viewer.ballot}
        isHost={viewer.isHost}
        onClosed={retry}
      />
    </div>
  );
}

/** Voting has closed: decided (with a way to the result) or being decided right now. */
export function ClosedCard({ decision }: { decision: DecisionView }) {
  const decided = decision.status === 'decided';
  return (
    <section aria-labelledby="closed" className="card rise p-6 text-center sm:p-8">
      <p aria-hidden="true" className="text-5xl">
        {decided ? '🎉' : '⏳'}
      </p>
      <h2 id="closed" className="mt-3 font-display text-2xl font-bold">
        {decided ? 'This one’s decided' : 'The host is deciding'}
      </h2>
      <p className="mt-2 text-muted">
        {decided
          ? 'Voting is closed. See what won, and why it’s fair.'
          : 'Voting has closed. The result will appear here in a moment.'}
      </p>
      {decided && (
        <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <Link href={`/d/${decision.slug}/result`} className="btn btn-primary w-full sm:w-auto">
            See what won and why
          </Link>
          <Link
            href={`/d/${decision.slug}/receipt`}
            className="btn btn-secondary min-h-13 w-full sm:w-auto"
          >
            Open the Fairness Receipt
          </Link>
        </div>
      )}
    </section>
  );
}
