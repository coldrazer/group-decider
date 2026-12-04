import { PageShell } from '@/components/page-shell';
import { StatsSkeleton } from '@/components/skeletons';

export default function Loading() {
  return (
    <PageShell width="wide">
      <StatsSkeleton />
    </PageShell>
  );
}
