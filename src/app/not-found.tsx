import Link from 'next/link';

import { SiteFooter, SiteHeader } from '@/components/site-header';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        tabIndex={-1}
        className="outline-none mx-auto w-full max-w-xl px-5 pt-16 pb-16 sm:px-8 sm:pt-24"
      >
        <p className="font-mono text-sm font-bold tracking-[0.18em] text-accent-ink uppercase">
          404
        </p>
        <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
          Nothing to decide here.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted">
          This link doesn&rsquo;t point to a page or a decision. Double-check it with whoever sent
          it, or start a fresh one.
        </p>
        <Link href="/" className="btn btn-primary mt-10">
          Go home
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
