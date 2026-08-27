import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';

export function usePersistentState<T>(
  key: string,
  initialValue: T,
  /**
   * Called when a write fails — in practice, a full storage quota. Must be referentially
   * stable: it re-triggers the write.
   */
  onWriteError?: (error: unknown) => void
): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    if (typeof window === 'undefined') return initialValue;
    try {
      const item = sessionStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error(`Error reading sessionStorage key "${key}":`, error);
      return initialValue;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (state === null || state === undefined) {
        sessionStorage.removeItem(key);
      } else {
        sessionStorage.setItem(key, JSON.stringify(state));
      }
    } catch (error) {
      console.error(`Error setting sessionStorage key "${key}":`, error);
      onWriteError?.(error);
    }
  }, [key, state, onWriteError]);

  return [state, setState];
}
