import { createContext, useContext } from 'react';
import { type DataContextValue } from '@/DataContext'

export const DataContext = createContext<DataContextValue | null>(null);

/** The shared input sheets and bounds. Throws outside DataProvider. */
export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}
