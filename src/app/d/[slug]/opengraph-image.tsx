import { decisionImage } from '@/server/og-image';

// The link preview for this page (see src/server/og-image.tsx). Rendered per request:
// the same link previews the invitation while voting is open and the winner after.
export const dynamic = 'force-dynamic';
export const alt = 'The decision on Group Decider: what won, and why it’s fair';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  return decisionImage((await params).slug);
}
