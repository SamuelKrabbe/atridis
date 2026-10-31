import { createSystem, defaultConfig, defineConfig } from '@chakra-ui/react';
import { FLAVORS, colorTree, type ColorNode } from './flavors';

type ConditionalColor = { value: { _light: string; _dark: string } };
type ConditionalTree = ConditionalColor | { [key: string]: ConditionalTree };

// Latte/Mocha are compiled in as the default light/dark pair so the app has
// correct colors before the ColorModeProvider effect runs (see color-mode.tsx,
// which overrides these CSS vars at runtime for the full 4-flavor picker).
function zipConditional(light: ColorNode, dark: ColorNode): ConditionalTree {
  if (typeof light === 'string' && typeof dark === 'string') {
    return { value: { _light: light, _dark: dark } };
  }
  if (typeof light === 'string' || typeof dark === 'string') {
    throw new Error('flavor color tree shape mismatch between light and dark');
  }
  const out: Record<string, ConditionalTree> = {};
  for (const key of Object.keys(light)) out[key] = zipConditional(light[key], dark[key]);
  return out;
}

const lightTree = colorTree(FLAVORS.latte);
const darkTree = colorTree(FLAVORS.mocha);

const colors: Record<string, ConditionalTree> = {};
for (const key of Object.keys(lightTree)) colors[key] = zipConditional(lightTree[key], darkTree[key]);

// The two semesters in the solution editor's load bars. Fixed hues rather than
// flavor accents: they were picked to stay apart under every color-vision
// deficiency, which a flavor's own blue and orange do not guarantee.
colors.semester = {
  s1: { value: { _light: '#1e66f5', _dark: '#5b8ff0' } },
  s2: { value: { _light: '#e5590a', _dark: '#d9773a' } },
};

const customConfig = defineConfig({
  // Chakra gives the pointer to its own Button only; hand-built buttons and
  // clickable rows need it too, or nothing reads as clickable.
  globalCss: {
    'button:not(:disabled), [role="button"]:not([aria-disabled="true"]), summary, label[for]': {
      cursor: 'pointer',
    },
    'button:disabled, [aria-disabled="true"]': { cursor: 'not-allowed' },
  },
  theme: {
    semanticTokens: { colors },
    // The solution editor's entrances: opacity and transform only, so they stay
    // on the compositor on slow machines.
    keyframes: {
      'edit-fade-in': { from: { opacity: 0 }, to: { opacity: 1 } },
      'edit-rise-in': {
        from: { opacity: 0, transform: 'translateY(12px) scale(0.98)' },
        to: { opacity: 1, transform: 'none' },
      },
      'edit-snackbar-in': {
        from: { opacity: 0, transform: 'translate(-50%, 8px)' },
        to: { opacity: 1, transform: 'translate(-50%, 0)' },
      },
    },
  },
});

export const system = createSystem(defaultConfig, customConfig);
