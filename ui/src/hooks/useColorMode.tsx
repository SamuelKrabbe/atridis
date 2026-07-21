import { createContext, useContext } from 'react';
import type { FlavorName } from '@/theme/flavors';

export type ColorMode = 'light' | 'dark';
export type ColorModePreference = FlavorName | 'system';

export type ColorModeContextValue = {
  preference: ColorModePreference;
  flavor: FlavorName;
  resolved: ColorMode;
  setPreference: (preference: ColorModePreference) => void;
};

export const ColorModeContext = createContext<ColorModeContextValue | null>(null);

export function useColorMode(): ColorModeContextValue {
  const ctx = useContext(ColorModeContext);
  if (!ctx) throw new Error('useColorMode must be used within a ColorModeProvider');
  return ctx;
}
