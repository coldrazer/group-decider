'use client';

import { useEffect, useId, useRef } from 'react';

import { Button } from './button';

/**
 * A modal "are you sure?" on the native <dialog>: the rest of the page is inert while it
 * is open, Escape cancels, and focus starts on the safe choice and returns to whatever
 * opened it.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  busyLabel,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      opener.current = document.activeElement;
      element.showModal();
      cancel.current?.focus();
    } else if (!open && element.open) {
      element.close();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        event.preventDefault(); // Escape: let the parent close it, so state stays in charge
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-0 text-ink shadow-raised open:[animation:pop_260ms_var(--ease-out-back)_both]"
    >
      <div className="p-6 sm:p-7">
        <p aria-hidden="true" className="text-4xl">
          🔒
        </p>
        <h2 id={titleId} className="mt-3 font-display text-2xl font-bold tracking-tight">
          {title}
        </h2>
        <p id={bodyId} className="mt-2 text-muted">
          {body}
        </p>
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-control bg-danger-soft px-4 py-3 text-sm text-danger-ink"
          >
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={cancel}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="btn btn-secondary min-h-12"
          >
            {cancelLabel}
          </button>
          <Button
            variant="primary"
            busy={busy}
            busyLabel={busyLabel}
            onClick={onConfirm}
            className="min-h-12"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
