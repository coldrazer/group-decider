import { PageShell } from '@/components/page-shell';
import { DashboardSkeleton } from '@/components/skeletons';

export default function Loading() {
  return (
    <PageShell width="wide">
      <DashboardSkeleton />
    </PageShell>
  );
}
