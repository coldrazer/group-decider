import { LoadingScreen, Skeleton } from './ui/states';

/**
 * Loading skeletons, one per data screen, shaped like the screen that replaces them so
 * nothing jumps when the content lands. Used by the routes' loading.tsx files.
 */

function HeaderSkeleton() {
  return (
    <div>
      <div className="flex gap-2">
        <Skeleton className="h-7 w-20 rounded-full" />
        <Skeleton className="h-7 w-28 rounded-full" />
        <Skeleton className="h-7 w-20 rounded-full" />
      </div>
      <Skeleton className="mt-4 h-11 w-3/4" />
      <Skeleton className="mt-3 h-5 w-1/2" />
      <Skeleton className="mt-6 h-13 w-full rounded-full" />
    </div>
  );
}

function OptionCardSkeleton() {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="mt-2 h-4 w-1/4" />
        </div>
        <Skeleton className="h-11 w-20 rounded-full" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        <Skeleton className="h-14 rounded-control" />
        <Skeleton className="h-14 rounded-control" />
        <Skeleton className="h-14 rounded-control" />
      </div>
    </div>
  );
}

export function RoomSkeleton() {
  return (
    <LoadingScreen label="Loading the ballot…">
      <HeaderSkeleton />
      <div className="mt-8 space-y-4">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-13 w-full rounded-control" />
        <OptionCardSkeleton />
        <OptionCardSkeleton />
        <OptionCardSkeleton />
      </div>
    </LoadingScreen>
  );
}

export function ResultSkeleton() {
  return (
    <LoadingScreen label="Loading the result…">
      <div className="mx-auto max-w-xl lg:max-w-none">
        <HeaderSkeleton />
      </div>
      <div className="mx-auto mt-8 grid max-w-xl gap-6 lg:max-w-none lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
        <div className="space-y-6">
          <div className="card flex flex-col items-center px-5 py-8">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-4 h-12 w-2/3" />
            <Skeleton className="mt-4 h-9 w-48 rounded-full" />
          </div>
          <div className="card p-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-4 h-6 w-full" />
            <Skeleton className="mt-2 h-6 w-4/5" />
          </div>
          <div className="card space-y-3 p-6">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-16 w-full rounded-tile" />
            <Skeleton className="h-16 w-full rounded-tile" />
          </div>
        </div>
        <div className="space-y-4">
          <Skeleton className="aspect-[1080/1350] w-full rounded-card" />
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-13 rounded-full" />
            <Skeleton className="h-13 rounded-full" />
          </div>
        </div>
      </div>
    </LoadingScreen>
  );
}

export function ReceiptSkeleton() {
  return (
    <LoadingScreen label="Loading the receipt…">
      <HeaderSkeleton />
      <div className="mx-auto mt-8 max-w-md space-y-4">
        <Skeleton className="aspect-[1080/1350] w-full rounded-card" />
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-13 rounded-full" />
          <Skeleton className="h-13 rounded-full" />
        </div>
      </div>
    </LoadingScreen>
  );
}

export function NewSkeleton() {
  return (
    <LoadingScreen label="Loading…">
      <Skeleton className="h-12 w-2/3" />
      <Skeleton className="mt-3 h-6 w-5/6" />
      <div className="mt-8 space-y-8">
        <div>
          <Skeleton className="h-4 w-44" />
          <Skeleton className="mt-2 h-16 w-full rounded-control" />
        </div>
        <div className="flex gap-2">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-11 w-24 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-13 w-full rounded-control" />
        <div className="card space-y-4 p-6">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-28 w-full rounded-card" />
          <Skeleton className="h-13 w-full rounded-control" />
        </div>
      </div>
    </LoadingScreen>
  );
}

export function DashboardSkeleton() {
  return (
    <LoadingScreen label="Loading your decisions…">
      <Skeleton className="h-12 w-2/3" />
      <Skeleton className="mt-3 h-5 w-1/2" />
      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        {[0, 1].map((index) => (
          <div key={index} className="card space-y-4 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <Skeleton className="size-11 rounded-control" />
              <div className="flex-1">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="mt-2 h-4 w-1/2" />
              </div>
              <Skeleton className="h-7 w-16 rounded-full" />
            </div>
            <div className="space-y-2 rounded-tile border border-line p-3">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-8 w-full rounded-control" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-11 w-20 rounded-full" />
              <Skeleton className="h-11 w-28 rounded-full" />
              <Skeleton className="h-11 w-24 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </LoadingScreen>
  );
}

export function StatsSkeleton() {
  return (
    <LoadingScreen label="Loading the stats…">
      <Skeleton className="h-12 w-1/2" />
      <Skeleton className="mt-3 h-5 w-1/3" />
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className={`card p-4 ${index === 0 ? 'col-span-2 lg:col-span-1' : ''}`}>
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-3 h-9 w-20" />
            <Skeleton className="mt-3 h-4 w-full" />
            {index === 0 && <Skeleton className="mt-3 h-10 w-full" />}
          </div>
        ))}
      </div>
    </LoadingScreen>
  );
}
