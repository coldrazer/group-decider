import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'soft' | 'ink';

/** A small ring that spins while a request is in flight (still, with reduced motion). */
export function Spinner({ className = 'size-4' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}

/**
 * The app's button. `busy` shows a spinner and blocks further presses while a request
 * is in flight. It uses aria-disabled rather than `disabled` for that, so keyboard focus
 * stays on the button instead of falling back to the top of the page.
 */
export function Button({
  variant = 'secondary',
  busy = false,
  busyLabel,
  className = '',
  children,
  onClick,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  busy?: boolean;
  /** What the button says while busy ("Deciding…"); defaults to its usual label. */
  busyLabel?: ReactNode;
}) {
  return (
    <button
      type={type}
      {...props}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      className={`btn btn-${variant} ${className}`}
    >
      {busy && <Spinner />}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}
