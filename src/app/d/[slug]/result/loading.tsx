import { PageShell } from '@/components/page-shell';
import { ResultSkeleton } from '@/components/skeletons';

export default function Loading() {
  return (
    <PageShell width="wide">
      <ResultSkeleton />
    </PageShell>
  );
}
