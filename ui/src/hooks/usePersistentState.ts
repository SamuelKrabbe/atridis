import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';

/** Where a value lives: with the tab, or with the browser */
export type StorageArea = 'session' | 'local';

function storageFor(area: StorageArea): Storage {
  return area === 'local' ? localStorage : sessionStorage;
}

/**
 * useState mirrored to Web Storage as JSON under `key`. Setting null or undefined removes
 * the key; a stored value that cannot be read falls back to `initialValue`.
 */
export function usePersistentState<T>(
  key: string,
  initialValue: T,
  /**
   * Called when a write fails — in practice, a full storage quota. Must be referentially
   * stable: it re-triggers the write.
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
