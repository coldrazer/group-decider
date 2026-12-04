import type { ReactNode } from 'react';

/**
 * The building blocks of the non-happy states every data screen has: skeletons while
 * loading, an empty state, an error with Retry, and the stale banner.
 */

/** A grey shimmering block standing in for content that is loading. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton ${className}`} />;
}

/** Wraps a screen's skeleton: announced once as "Loading…", hidden from everything else. */
export function LoadingScreen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-state="loading">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      data-state="empty"
      className="flex flex-col items-center rounded-card border-2 border-dashed border-line px-6 py-8 text-center"
    >
      <span aria-hidden="true" className="text-4xl">
        {icon}
      </span>
      <p className="mt-3 font-display text-lg font-bold">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      data-state="error"
      className="flex flex-col items-start gap-3 rounded-card border border-danger bg-danger-soft p-5 sm:flex-row sm:items-center"
    >
      <span aria-hidden="true" className="text-3xl">
        😵‍💫
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold text-danger-ink">{title}</p>
        <p className="mt-0.5 text-sm text-ink">{message}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-secondary shrink-0">
          {retryLabel}
        </button>
      )}
    </div>
  );
}

/** Shown when live updates keep failing: the screen may be out of date. */
export function StaleBanner({ since, onRetry }: { since: string; onRetry: () => void }) {
  return (
    <div
      role="status"
      data-state="stale"
      className="flex items-center gap-3 rounded-tile border border-warn-ink bg-warn-soft px-4 py-3 text-sm text-ink"
    >
      <span aria-hidden="true" className="text-xl">
        📡
      </span>
      <p className="min-w-0 flex-1">
        <span className="font-bold text-warn-ink">Can&rsquo;t reach the server.</span> Showing what
        we had at {since}. We&rsquo;ll keep trying.
      </p>
      <button type="button" onClick={onRetry} className="btn btn-secondary shrink-0">
        Retry
      </button>
    </div>
  );
}
