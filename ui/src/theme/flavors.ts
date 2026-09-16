import { frappe, latte, macchiato, mocha } from './catppuccin';

export type FlavorName = 'latte' | 'frappe' | 'macchiato' | 'mocha';
export type FlavorMode = 'light' | 'dark';
export type Palette = { [K in keyof typeof latte]: string };

export type Flavor = {
  name: FlavorName;
  mode: FlavorMode;
  label: string;
  palette: Palette;
};

export const FLAVORS: Record<FlavorName, Flavor> = {
  latte: { name: 'latte', mode: 'light', label: 'Latte', palette: latte },
  frappe: { name: 'frappe', mode: 'dark', label: 'Frappé', palette: frappe },
  macchiato: { name: 'macchiato', mode: 'dark', label: 'Macchiato', palette: macchiato },
  mocha: { name: 'mocha', mode: 'dark', label: 'Mocha', palette: mocha },
};

export const FLAVOR_ORDER: FlavorName[] = ['latte', 'frappe', 'macchiato', 'mocha'];

export type ColorNode = string | { [key: string]: ColorNode };
export type ColorTree = Record<string, ColorNode>;

function accentNode(hex: string, contrast: string): ColorNode {
  const wash = (alphaHex: string): string => `${hex}${alphaHex}`;
  const solid = hex;
  const subtle = wash('2e');
  const muted = wash('4d');
  return {
    contrast,
    fg: solid,
    subtle,
    muted,
    emphasized: wash('73'),
    solid,
    focusRing: solid,
    border: solid,
    50: solid, 100: solid, 200: subtle, 300: muted,
    400: solid, 500: solid, 600: solid, 700: solid, 800: solid, 900: solid,
  };
}

// Latte's accents are dark/saturated enough for white text; the three dark
// flavors use pastel accents that need dark text instead. Yellow is dim in
// every flavor, so it always gets dark text.
function accentContrast(flavor: Flavor): string {
  return flavor.mode === 'light' ? 'white' : flavor.palette.crust;
}

export function colorTree(flavor: Flavor): ColorTree {
  const p = flavor.palette;
  return {
    bg: { DEFAULT: p.base, panel: p.base, subtle: p.mantle, muted: p.surface0, emphasized: p.surface1 },
    fg: { DEFAULT: p.text, muted: p.subtext0, important: p.text, error: p.red },
    border: { DEFAULT: p.surface1, emphasized: p.surface2 },
    gray: {
      contrast: flavor.mode === 'light' ? 'white' : 'black',
      fg: p.text,
      subtle: p.mantle,
      muted: p.surface0,
      emphasized: p.surface1,
      solid: p.text,
      focusRing: p.overlay1,
      border: p.surface2,
    },
    red: accentNode(p.red, accentContrast(flavor)),
    green: accentNode(p.green, accentContrast(flavor)),
    blue: accentNode(p.blue, accentContrast(flavor)),
    purple: accentNode(p.mauve, accentContrast(flavor)),
    yellow: accentNode(p.yellow, p.crust),
  };
}

// Mirrors Chakra's own token->CSS-var naming (styled-system/css-var.js):
// join the path with "-", then insert a "-" before every uppercase letter.
function dashCase(s: string): string {
  return s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function cssVarName(path: string[]): string {
  const clean = path.filter((segment) => segment !== 'DEFAULT');
  return `--${dashCase(['chakra', 'colors', ...clean].join('-'))}`;
}

function flattenLeaves(node: ColorNode, path: string[], out: Array<[string, string]>): void {
  if (typeof node === 'string') {
    out.push([cssVarName(path), node]);
    return;
  }
  for (const [key, child] of Object.entries(node)) flattenLeaves(child, [...path, key], out);
}

export function flavorCssVars(flavor: Flavor): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  flattenLeaves(colorTree(flavor), [], out);
  return out;
}

/**
 * Overrides Chakra's color variables on the root element. Only Latte and Mocha are compiled
 * into the theme, so this is how the other flavors take effect.
 */
export function applyFlavorVars(flavor: Flavor): void {
  const style = document.documentElement.style;
  for (const [name, value] of flavorCssVars(flavor)) style.setProperty(name, value);
}
