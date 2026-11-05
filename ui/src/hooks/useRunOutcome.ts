import { useCallback, useEffect, useRef } from 'react';
import { usePersistentState } from '@/hooks/usePersistentState';
import { validationProblems } from '@/api/client';
import { describeException } from '@/utils/apiError';
import type { ApiProblem } from '@/types/solver';

/** Smooth unless the reader asked the system for less motion */
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

export interface RunOutcome<T> {
  result: T | null;
  error: string | null;
  /** Problems the user can jump to. Null when no sheet is responsible. */
  problems: ApiProblem[] | null;
  /** Goes on the empty div the page scrolls to once a run has something to show. */
  anchor: (node: HTMLDivElement | null) => void;
  /** Scrolls to that anchor, for a page with its own reason to. */
  scrollToAnchor: () => void;
  /** Clears the last outcome, for a run about to start. */
  reset: () => void;
  succeed: (result: T) => void;
  /** Records a thrown value as problems to jump to, or as one message. */
  fail: (error: unknown) => void;
  /**
   * Records a failure that has both: the banner takes the message as its
   * headline and the problems as its body.
   */
  failWith: (message: string, problems: ApiProblem[] | null) => void;
}

/**
 * The result, failure and scroll behaviour the three run pages share
 *
 * Everything is held in sessionStorage under `prefix` — one per page — because
 * App.tsx unmounts a page on every tab switch: without it, leaving the tab
 * would throw away a result the run had already produced.
 */
export function useRunOutcome<T>(prefix: string): RunOutcome<T> {
  const [result, setResult] = usePersistentState<T | null>(`${prefix}_result`, null);
  const [error, setError] = usePersistentState<string | null>(`${prefix}_error`, null);
  const [problems, setProblems] = usePersistentState<ApiProblem[] | null>(
    `${prefix}_val_errors`,
    null,
  );

  // Remounting on every tab switch would otherwise re-scroll on a result the
  // reader has already been shown.
  const [scrolled, setScrolled] = usePersistentState<boolean>(`${prefix}_scrolled_res`, false);
  const [notifiedFail, setNotifiedFail] = usePersistentState<boolean>(
    `${prefix}_notified_fail`,
    false,
  );

  const anchorRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRef = useRef<boolean>(false);

  const anchor = useCallback((node: HTMLDivElement | null): void => {
    anchorRef.current = node;
  }, []);

  const scrollNow = useCallback((delayMs: number): void => {
    setTimeout(() => {
      anchorRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }, delayMs);
  }, []);

  // Scrolling a hidden tab does nothing, so defer it until the reader is back.
  const scrollToAnchor = useCallback((): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      pendingScrollRef.current = true;
      return;
    }
    scrollNow(80);
  }, [scrollNow]);

  useEffect(() => {
    const onVisibilityChange = (): void => {
      if (document.visibilityState !== 'visible' || !pendingScrollRef.current) return;
      pendingScrollRef.current = false;
      scrollNow(100);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [scrollNow]);

  useEffect(() => {
    if (!result || scrolled) return;
    setScrolled(true);
    scrollToAnchor();
  }, [result, scrolled, setScrolled, scrollToAnchor]);

  useEffect(() => {
    if (!(error || problems?.length) || notifiedFail) return;
    setNotifiedFail(true);
    scrollToAnchor();
  }, [error, problems, notifiedFail, setNotifiedFail, scrollToAnchor]);

  const reset = useCallback((): void => {
    setResult(null);
    setError(null);
    setProblems(null);
    setScrolled(false);
    setNotifiedFail(false);
  }, [setResult, setError, setProblems, setScrolled, setNotifiedFail]);

  const succeed = useCallback((value: T): void => {
    setResult(value);
  }, [setResult]);

  // Each branch clears the other: a failed resubmit keeps the result but must
  // not leave the previous failure's message beside the new one.
  const fail = useCallback((thrown: unknown): void => {
    const found: ApiProblem[] | null = validationProblems(thrown);
    if (found) {
      setProblems(found);
      setError(null);
      return;
    }
    setError(describeException(thrown));
    setProblems(null);
  }, [setProblems, setError]);

  const failWith = useCallback((message: string, found: ApiProblem[] | null): void => {
    setProblems(found);
    setError(message);
  }, [setProblems, setError]);

  return {
    result, error, problems, anchor, scrollToAnchor, reset, succeed, fail, failWith,
  };
}
