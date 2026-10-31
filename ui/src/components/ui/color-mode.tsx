import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { IconButton, Menu, Portal } from '@chakra-ui/react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import {
  ColorModeContext,
  useColorMode,
  type ColorMode,
  type ColorModeContextValue,
  type ColorModePreference,
} from '@/hooks/useColorMode';
import { PALETTES } from '@/theme/palette';

const STORAGE_KEY = 'atridis-color-mode';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function isPreference(value: string): value is ColorModePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function readStoredPreference(): ColorModePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored !== null && isPreference(stored) ? stored : 'system';
  } catch (error) {
    console.error(`Error reading localStorage key "${STORAGE_KEY}":`, error);
    return 'system';
  }
}

function readSystemMode(): ColorMode {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

export function ColorModeProvider({ children }: { children: ReactNode }): JSX.Element {
  const [preference, setPreferenceState] = useState<ColorModePreference>(readStoredPreference);
  const [systemMode, setSystemMode] = useState<ColorMode>(readSystemMode);

  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent): void => setSystemMode(e.matches ? 'dark' : 'light');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const resolved: ColorMode = preference === 'system' ? systemMode : preference;

  // Before paint, so the view transition's new snapshot already shows the theme.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.classList.toggle('light', resolved === 'light');
    root.style.colorScheme = resolved;
    // Both media-scoped tags take the header color, so a chosen theme also
    // overrides the system's in the browser toolbar.
    document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
      meta.setAttribute('content', PALETTES[resolved].bgSubtle);
    });
  }, [resolved]);

  const setPreference = useCallback((next: ColorModePreference): void => {
    const apply = (): void => flushSync(() => setPreferenceState(next));
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm || typeof document.startViewTransition !== 'function') apply();
    else document.startViewTransition(apply);
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch (error) {
      console.error(`Error setting localStorage key "${STORAGE_KEY}":`, error);
    }
  }, []);

  const value = useMemo<ColorModeContextValue>(
    () => ({ preference, resolved, setPreference }),
    [preference, resolved, setPreference]
  );

  return <ColorModeContext.Provider value={value}>{children}</ColorModeContext.Provider>;
}

const OPTIONS: Array<{ value: ColorModePreference; label: string; icon: typeof Sun }> = [
  { value: 'system', label: 'Sistema', icon: Monitor },
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
];

export function ThemeMenu(): JSX.Element {
  const { preference, resolved, setPreference } = useColorMode();
  const ActiveIcon = resolved === 'dark' ? Moon : Sun;
  const label = OPTIONS.find((option) => option.value === preference)?.label ?? 'Sistema';

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <IconButton size="sm" variant="ghost" aria-label="Alternar tema" title={`Tema: ${label}`}>
          <ActiveIcon size={16} />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            <Menu.RadioItemGroup
              value={preference}
              onValueChange={(details) => setPreference(details.value as ColorModePreference)}
            >
              {OPTIONS.map(({ value, label: itemLabel, icon: ItemIcon }) => (
                <Menu.RadioItem key={value} value={value}>
                  <ItemIcon size={14} />
                  {itemLabel}
                  <Menu.ItemIndicator>
                    <Check size={14} />
                  </Menu.ItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioItemGroup>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
