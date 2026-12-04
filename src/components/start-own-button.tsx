'use client';

import Link from 'next/link';

import { trackEvent } from '@/lib/api-client';

/**
 * "Start your own decision": logs start_own_clicked for the decision it was clicked on,
 * then goes to /new (which starts from that decision's category). The log is fire and
 * forget, so a slow or failed request never delays or blocks the click.
 */
export function StartOwnButton({
  slug,
  className = 'btn btn-primary',
}: {
  slug: string;
  className?: string;
}) {
  return (
    <Link
      href={`/new?from=${slug}`}
      className={className}
      onClick={() => trackEvent(slug, { kind: 'start_own_clicked' })}
    >
      Start your own decision <span aria-hidden="true">→</span>
    </Link>
  );
}
