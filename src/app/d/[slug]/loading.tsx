import { PageShell } from '@/components/page-shell';
import { RoomSkeleton } from '@/components/skeletons';

export default function Loading() {
  return (
    <PageShell>
      <RoomSkeleton />
    </PageShell>
  );
}
