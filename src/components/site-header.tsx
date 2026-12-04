import Link from 'next/link';

import { Logo } from './logo';

export function SiteHeader({ cta = true }: { cta?: boolean }) {
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 pt-4 sm:px-8 sm:pt-6">
      <Logo />
      <nav aria-label="Primary" className="flex items-center gap-1 text-sm font-semibold">
        <Link
          href="/dashboard"
          className="hidden min-h-11 items-center rounded-full px-3 whitespace-nowrap text-muted transition-colors hover:bg-surface-sunken hover:text-ink sm:inline-flex"
        >
          Your decisions
        </Link>
        {cta && (
          <Link
            href="/new"
            className="inline-flex min-h-11 items-center gap-1 rounded-full border-[1.5px] border-line-strong bg-surface px-4 whitespace-nowrap transition-colors hover:bg-surface-sunken"
          >
            <span aria-hidden="true">+</span>
            <span className="sm:hidden">New</span>
            <span className="hidden sm:inline">Start a decision</span>
          </Link>
        )}
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 pt-12 pb-10 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
      <p>Group Decider · the option nobody hates.</p>
      <nav aria-label="Footer" className="-ml-3 flex flex-wrap gap-1 sm:mr-[-0.75rem] sm:ml-0">
        <Link
          href="/dashboard"
          className="inline-flex min-h-11 items-center rounded-full px-3 hover:text-ink"
        >
          Your decisions
        </Link>
        <Link
          href="/#how-its-fair"
          className="inline-flex min-h-11 items-center rounded-full px-3 hover:text-ink"
        >
          How it&rsquo;s fair
        </Link>
        <a
          href="/api/health"
          className="inline-flex min-h-11 items-center rounded-full px-3 hover:text-ink"
        >
          System status
        </a>
      </nav>
    </footer>
  );
}
