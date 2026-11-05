import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * Função de identidade fixa que sempre chama o `fn` mais recente. Só para
 * handlers de evento: chamada durante a renderização, veria o `fn` anterior.
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
