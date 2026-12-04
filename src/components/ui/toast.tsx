'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type ToastInput = {
  message: string;
  tone?: 'neutral' | 'error';
  /** An action such as Undo. Pressing it runs `onAction` and closes the toast. */
  action?: { label: string; onAction: () => void };
  /** Move keyboard focus to the action (after the thing that had focus was removed). */
  focusAction?: boolean;
  /** Where focus goes if it was inside the toast when it closes. */
  returnFocus?: () => HTMLElement | null | undefined;
  durationMs?: number;
};

type Toast = ToastInput & { id: number };

const ToastContext = createContext<{ show: (toast: ToastInput) => void } | null>(null);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast needs a <ToastProvider>');
  return context;
}

/**
 * Short notices at the bottom of the screen ("Removed Sushi Zen · Undo", "Couldn't save
 * your vote"). One at a time; a new one replaces the old. They close themselves after
 * a few seconds, but not while hovered or while a keyboard user is on them.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const nextId = useRef(1);

  const show = useCallback((input: ToastInput) => {
    setToast({ ...input, id: nextId.current++ });
  }, []);
  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-label="Notifications"
        role="region"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] z-50 flex justify-center px-4"
      >
        {toast && <ToastCard key={toast.id} toast={toast} onClose={() => setToast(null)} />}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const [paused, setPaused] = useState(false);
  const duration = toast.durationMs ?? (toast.action ? 6000 : 4000);

  const close = useCallback(() => {
    const hadFocus = card.current?.contains(document.activeElement);
    onClose();
    if (hadFocus) toast.returnFocus?.()?.focus();
  }, [onClose, toast]);

  useEffect(() => {
    if (toast.focusAction) action.current?.focus();
  }, [toast.focusAction]);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(close, duration);
    return () => clearTimeout(timer);
  }, [paused, close, duration]);

  return (
    <div
      ref={card}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={(event) => setPaused(event.target.matches(':focus-visible'))}
      onBlur={() => setPaused(false)}
      onKeyDown={(event) => event.key === 'Escape' && close()}
      className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-tile px-4 py-3 shadow-raised [animation:toast-in_260ms_var(--ease-out-soft)_both] ${
        toast.tone === 'error' ? 'bg-danger-soft text-ink' : 'bg-ink text-canvas'
      }`}
    >
      <p className="min-w-0 flex-1 text-sm font-medium">{toast.message}</p>
      {toast.action && (
        <button
          ref={action}
          type="button"
          onClick={() => {
            toast.action?.onAction();
            onClose();
          }}
          className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold underline-offset-4 hover:underline ${
            toast.tone === 'error' ? 'text-danger-ink' : 'text-canvas'
          }`}
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={close}
        aria-label="Dismiss"
        className={`grid size-11 shrink-0 place-items-center rounded-full ${
          toast.tone === 'error' ? 'text-ink' : 'text-canvas'
        }`}
      >
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
}
