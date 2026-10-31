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
import { Check, CloudMoon, Moon, Sun, SunMoon } from 'lucide-react';
import { applyFlavorVars, FLAVOR_ORDER, FLAVORS, type FlavorName } from '@/theme/flavors';
import {
  ColorModeContext,
  useColorMode,
  type ColorMode,
  type ColorModeContextValue,
  type ColorModePreference,
} from '@/hooks/useColorMode';

const STORAGE_KEY = 'atridis-color-mode';
const DARK_QUERY = '(prefers-color-scheme: dark)';
const SYSTEM_LIGHT_FLAVOR: FlavorName = 'latte';
const SYSTEM_DARK_FLAVOR: FlavorName = 'mocha';

function isFlavorName(value: string): value is FlavorName {
  return value in FLAVORS;
}

function readStoredPreference(): ColorModePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored !== null && (stored === 'system' || isFlavorName(stored)) ? stored : 'system';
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

  const flavor: FlavorName =
    preference === 'system'
      ? systemMode === 'dark' ? SYSTEM_DARK_FLAVOR : SYSTEM_LIGHT_FLAVOR
      : preference;
  const resolved: ColorMode = FLAVORS[flavor].mode;

  // Before paint, so the view transition's new snapshot already shows the theme.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.classList.toggle('light', resolved === 'light');
    root.style.colorScheme = resolved;
    applyFlavorVars(FLAVORS[flavor]);
  }, [flavor, resolved]);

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
    () => ({ preference, flavor, resolved, setPreference }),
    [preference, flavor, resolved, setPreference]
  );

  return <ColorModeContext.Provider value={value}>{children}</ColorModeContext.Provider>;
}

const FLAVOR_ICON: Record<FlavorName, typeof Sun> = {
  latte: Sun,
  frappe: CloudMoon,
  macchiato: SunMoon,
  mocha: Moon,
};

export function ThemeMenu(): JSX.Element {
  const { preference, flavor, setPreference } = useColorMode();
  const ActiveIcon = FLAVOR_ICON[flavor];

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <IconButton
          size="sm"
          variant="ghost"
          aria-label="Alternar tema"
          title={`Tema: ${FLAVORS[flavor].label}`}
        >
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
              <Menu.RadioItem value="system">
                Sistema
                <Menu.ItemIndicator>
                  <Check size={14} />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
              <Menu.Separator />
              {FLAVOR_ORDER.map((name) => {
                const ItemIcon = FLAVOR_ICON[name];
                return (
                  <Menu.RadioItem key={name} value={name}>
                    <ItemIcon size={14} />
                    {FLAVORS[name].label}
                    <Menu.ItemIndicator>
                      <Check size={14} />
                    </Menu.ItemIndicator>
                  </Menu.RadioItem>
                );
              })}
            </Menu.RadioItemGroup>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
