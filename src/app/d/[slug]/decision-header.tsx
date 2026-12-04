import Link from 'next/link';

import type { DecisionView } from '@/contracts';
import { LocalTime } from '@/components/local-time';
import { categoryEmoji, categoryLabel, plural } from '@/lib/format';

const statusLabel = { open: 'Voting open', deciding: 'Deciding', decided: 'Decided' } as const;
const statusDot = { open: 'bg-success', deciding: 'bg-accent', decided: 'bg-ink' } as const;

/** Title block plus the tabs every /d/[slug] page shares. */
export function DecisionHeader({
  decision,
  current,
}: {
  decision: DecisionView;
  current: 'vote' | 'result' | 'receipt';
}) {
  const tabs = [
    { key: 'vote', href: `/d/${decision.slug}`, label: 'Vote' },
    { key: 'result', href: `/d/${decision.slug}/result`, label: 'Result' },
    { key: 'receipt', href: `/d/${decision.slug}/receipt`, label: 'Receipt' },
  ] as const;

  return (
    <header>
      <p className="flex flex-wrap items-center gap-2 text-caption font-semibold text-muted">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-sunken px-3 py-1">
          <span aria-hidden="true">{categoryEmoji[decision.category]}</span>
          {categoryLabel[decision.category]}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-sunken px-3 py-1">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${statusDot[decision.status]}`}
          />
          {statusLabel[decision.status]}
        </span>
        {decision.status !== 'open' && (
          // While voting is open the live list below has the count; this header doesn't poll.
          <span className="inline-flex items-center rounded-full bg-surface-sunken px-3 py-1">
            {plural(decision.voters.length, 'voter')}
          </span>
        )}
      </p>
      <h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight text-balance break-words sm:text-5xl">
        {decision.title}
      </h1>
      {decision.context && <p className="mt-2 text-lg text-muted">{decision.context}</p>}
      {decision.deadlineAt && decision.status === 'open' && (
        <p className="mt-2 text-sm text-muted">
          <span aria-hidden="true">⏰ </span>Closes <LocalTime iso={decision.deadlineAt} />
        </p>
      )}
      <nav
        aria-label="Decision"
        className="mt-6 grid grid-cols-3 gap-1 rounded-full bg-surface-sunken p-1 text-sm font-semibold"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={tab.key === current ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center justify-center rounded-full transition-colors ${
              tab.key === current ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
