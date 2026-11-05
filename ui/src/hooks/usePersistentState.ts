import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';

/** Onde o valor fica: na aba do navegador ou no navegador todo */
export type StorageArea = 'session' | 'local';

function storageFor(area: StorageArea): Storage {
  return area === 'local' ? localStorage : sessionStorage;
}

/**
 * `useState` espelhado no Web Storage como JSON sob `key`. Atribuir null ou
 * undefined remove a chave; um valor ilegível volta a `initialValue`.
 */
export function usePersistentState<T>(
  key: string,
  initialValue: T,
  /**
   * Chamado quando uma gravação falha (na prática, cota cheia). Precisa de
   * identidade estável: uma função nova refaz a gravação.
   */
  onWriteError?: (error: unknown) => void,
  area: StorageArea = 'session',
): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    if (typeof window === 'undefined') return initialValue;
    try {
      const item = storageFor(area).getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error(`Error reading ${area}Storage key "${key}":`, error);
      return initialValue;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (state === null || state === undefined) {
        storageFor(area).removeItem(key);
      } else {
        storageFor(area).setItem(key, JSON.stringify(state));
      }
    } catch (error) {
      console.error(`Error setting ${area}Storage key "${key}":`, error);
      onWriteError?.(error);
    }
  }, [key, state, onWriteError, area]);

  return [state, setState];
}
