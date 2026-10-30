import { useCallback, useRef, useState } from 'react';

/** One notice: what just happened, and optionally a way to take it back */
export interface SnackbarMessage {
  text: string;
  action?: { label: string; onClick: () => void };
}

export interface ShownMessage extends SnackbarMessage {
  /** Restarts the timer and the entry animation when the same text comes twice */
  id: number;
}

/**
 * The editor's own notices: one at a time, the newest replacing the last, so a
 * run of moves never stacks a column of toasts over the support panel. Errors
 * and warnings still go to the app's toaster.
 */
export function useSnackbar(): {
  message: ShownMessage | null;
  show: (m: SnackbarMessage) => void;
  hide: () => void;
} {
  const [message, setMessage] = useState<ShownMessage | null>(null);
  const next = useRef<number>(0);
  const show = useCallback((m: SnackbarMessage) => {
    next.current += 1;
    setMessage({ ...m, id: next.current });
  }, []);
  const hide = useCallback(() => setMessage(null), []);
  return { message, show, hide };
}
