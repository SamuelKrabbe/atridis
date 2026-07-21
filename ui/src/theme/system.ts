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

const customConfig = defineConfig({
  theme: {
    semanticTokens: { colors },
  },
});

export const system = createSystem(defaultConfig, customConfig);
