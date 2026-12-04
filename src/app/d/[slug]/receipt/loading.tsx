import { PageShell } from '@/components/page-shell';
import { ReceiptSkeleton } from '@/components/skeletons';

export default function Loading() {
  return (
    <PageShell>
      <ReceiptSkeleton />
    </PageShell>
  );
}
