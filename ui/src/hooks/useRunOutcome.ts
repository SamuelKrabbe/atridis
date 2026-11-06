import { useCallback, useEffect, useRef } from 'react';
import { usePersistentState } from '@/hooks/usePersistentState';
import { validationProblems } from '@/api/client';
import { describeException } from '@/utils/apiError';
import type { ApiProblem } from '@/types/solver';

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function outcomeKeys(prefix: string): Record<string, string> {
  return {
    result: `${prefix}_result`,
    error: `${prefix}_error`,
    problems: `${prefix}_val_errors`,
    scrolled: `${prefix}_scrolled_res`,
    notifiedFail: `${prefix}_notified_fail`,
  };
}

/** Apaga do sessionStorage o resultado e a falha de `prefix`, para quando a página está desmontada */
export function clearStoredOutcome(prefix: string): void {
  try {
    Object.values(outcomeKeys(prefix)).forEach(key => sessionStorage.removeItem(key));
  } catch (error: unknown) {
    console.error(`Error clearing the stored outcome "${prefix}":`, error);
  }
}

export interface RunOutcome<T> {
  result: T | null;
  error: string | null;
  /** Problemas com destino de salto; null quando a culpa não é das planilhas */
  problems: ApiProblem[] | null;
  /** Ref da div vazia para onde a página rola quando há resultado ou falha */
  anchor: (node: HTMLDivElement | null) => void;
  /** Rola até a âncora quando a página tem outro motivo para isso */
  scrollToAnchor: () => void;
  /** Limpa o resultado anterior antes de uma nova execução */
  reset: () => void;
  succeed: (result: T) => void;
  /** Registra um erro lançado como problemas com destino ou como mensagem */
  fail: (error: unknown) => void;
  /** Registra mensagem e problemas juntos: a mensagem vira o título do banner */
  failWith: (message: string, problems: ApiProblem[] | null) => void;
}

/**
 * Resultado, falha e rolagem das três páginas de execução, guardados no
 * sessionStorage sob `prefix`: App.tsx desmonta a página a cada troca de aba, e
 * o resultado não pode se perder.
 */
export function useRunOutcome<T>(prefix: string): RunOutcome<T> {
  const keys = outcomeKeys(prefix);
  const [result, setResult] = usePersistentState<T | null>(keys.result, null);
  const [error, setError] = usePersistentState<string | null>(keys.error, null);
  const [problems, setProblems] = usePersistentState<ApiProblem[] | null>(keys.problems, null);

  // Sem isso, cada troca de aba rolaria de novo até um resultado já visto.
  const [scrolled, setScrolled] = usePersistentState<boolean>(keys.scrolled, false);
  const [notifiedFail, setNotifiedFail] = usePersistentState<boolean>(
    keys.notifiedFail,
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

  // Rolar com a aba do navegador oculta não tem efeito: adia até o usuário voltar.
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

  // Cada ramo limpa o outro: um reenvio que falha mantém o resultado, mas não a
  // falha anterior ao lado da nova.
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
