import { PageShell } from '@/components/page-shell';
import { NewSkeleton } from '@/components/skeletons';

export default function Loading() {
  return (
    <PageShell>
      <NewSkeleton />
    </PageShell>
  );
}
