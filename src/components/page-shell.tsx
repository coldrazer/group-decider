import { SiteFooter, SiteHeader } from './site-header';

const widths = { narrow: 'max-w-xl', wide: 'max-w-5xl' } as const;

/**
 * Header, one centred column, footer. Phones get the full width with 16px gutters; the
 * column stays a comfortable reading width on big screens. `wide` is for the result
 * page, which puts the receipt beside the details on a laptop.
 */
export function PageShell({
  children,
  cta = true,
  width = 'narrow',
}: Readonly<{ children: React.ReactNode; cta?: boolean; width?: keyof typeof widths }>) {
  return (
    <>
      <SiteHeader cta={cta} />
      <main
        id="main"
        tabIndex={-1}
        className={`mx-auto w-full outline-none ${widths[width]} px-4 pt-8 pb-16 sm:px-6 sm:pt-12`}
      >
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
