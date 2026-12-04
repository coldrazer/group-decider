import type { Metadata, Viewport } from 'next';

import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/inter';
import './globals.css';

import { ToastProvider } from '@/components/ui/toast';
import { APP_NAME } from '@/lib/app';
import { publicOrigin } from '@/server/origin';
import { dark, light } from '@/styles/tokens';

/**
 * Site-wide metadata. `metadataBase` makes every link-preview URL absolute (chat apps need
 * that); it's the public origin, APP_URL or the request's own, so it's set per request.
 */
export async function generateMetadata(): Promise<Metadata> {
  return { ...siteMetadata, metadataBase: await publicOrigin() };
}

const siteMetadata: Metadata = {
  title: {
    default: `${APP_NAME}: settle group decisions in under a minute`,
    template: `%s · ${APP_NAME}`,
  },
  description:
    'Share one link. Everyone rates the options, spends one veto and sets their limits. A fairness engine picks the option nobody hates, and everyone gets a receipt that shows the math.',
  applicationName: APP_NAME,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: light.canvas },
    { media: '(prefers-color-scheme: dark)', color: dark.canvas },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-canvas"
        >
          Skip to content
        </a>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
