import { createContext, useContext } from 'react';
import type { ColorMode } from '@/theme/palette';

export type { ColorMode };
export type ColorModePreference = ColorMode | 'system';

export type ColorModeContextValue = {
  preference: ColorModePreference;
  resolved: ColorMode;
  setPreference: (preference: ColorModePreference) => void;
};

export const ColorModeContext = createContext<ColorModeContextValue | null>(null);

export function useColorMode(): ColorModeContextValue {
  const ctx = useContext(ColorModeContext);
  if (!ctx) throw new Error('useColorMode must be used within a ColorModeProvider');
  return ctx;
}
