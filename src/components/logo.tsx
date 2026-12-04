import Link from 'next/link';

import { APP_NAME } from '@/lib/app';

/** Wordmark + check-in-a-tile mark (same art as the favicon). */
export function Logo() {
  return (
    <Link
      href="/"
      className="group inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg font-display text-lg font-bold tracking-tight whitespace-nowrap"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        className="size-8 transition-transform duration-200 group-hover:-rotate-6"
      >
        <rect width="64" height="64" rx="16" className="fill-ink" />
        <path
          d="M20 33.5l8 8 16-18"
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-accent"
        />
      </svg>
      {APP_NAME}
    </Link>
  );
}
