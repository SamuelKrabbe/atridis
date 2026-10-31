export type ColorMode = 'light' | 'dark';

export type Palette = {
  bg: string;
  bgSubtle: string;
  bgMuted: string;
  bgEmphasized: string;
  fg: string;
  fgMuted: string;
  fgSubtle: string;
  /** Small mono labels and section headings */
  fgLabel: string;
  border: string;
  borderEmphasized: string;
  /** Text on a solid accent */
  onAccent: string;
  brand: string;
  red: string;
  green: string;
  blue: string;
  orange: string;
  purple: string;
  yellow: string;
  /** Yellow as text: the solid yellow is too light to read on the light background */
  yellowFg: string;
  /** Text on the solid yellow, which is too light for `onAccent` in the light theme */
  onYellow: string;
};

/**
 * Every accent reaches 4.5:1 both as text on `bg`/`bgSubtle` and under its
 * `onAccent` text. Keep that when changing one.
 */
export const PALETTES: Record<ColorMode, Palette> = {
  light: {
    bg: '#fdfcfa',
    bgSubtle: '#f5f4f0',
    bgMuted: '#ebe9e4',
    bgEmphasized: '#dedbd4',
    fg: '#2e2b27',
    fgMuted: '#6a655d',
    fgSubtle: '#77726a',
    fgLabel: '#6a655d',
    border: '#e5e2db',
    borderEmphasized: '#cfcbc2',
    onAccent: '#ffffff',
    brand: '#4e6e55',
    red: '#b42318',
    green: '#1f7a3d',
    blue: '#2a62b8',
    orange: '#b5470b',
    purple: '#6e4bb5',
    yellow: '#c98a00',
    yellowFg: '#8a5c00',
    onYellow: '#2e2b27',
  },
  dark: {
    bg: '#2a2927',
    bgSubtle: '#242321',
    bgMuted: '#353331',
    bgEmphasized: '#42403c',
    fg: '#ecebe7',
    fgMuted: '#c4c0b8',
    fgSubtle: '#a29e96',
    fgLabel: '#ecebe7',
    border: '#3e3b38',
    borderEmphasized: '#524e4a',
    onAccent: '#151413',
    brand: '#a9c59a',
    red: '#f08a80',
    green: '#6fcf97',
    blue: '#8db4f0',
    orange: '#f0a060',
    purple: '#c3a6ec',
    yellow: '#e9c46a',
    yellowFg: '#e9c46a',
    onYellow: '#151413',
  },
};

export type ColorNode = string | { [key: string]: ColorNode };
export type ColorTree = Record<string, ColorNode>;

function accentNode(solid: string, contrast: string, fg: string = solid): ColorNode {
  const wash = (alphaHex: string): string => `${solid}${alphaHex}`;
  const subtle = wash('2e');
  const muted = wash('4d');
  return {
    contrast,
    fg,
    subtle,
    muted,
    emphasized: wash('73'),
    solid,
    focusRing: solid,
    border: solid,
    50: subtle, 100: subtle, 200: subtle, 300: muted,
    400: solid, 500: solid, 600: fg, 700: fg, 800: fg, 900: fg,
  };
}

/** Chakra's semantic color tokens for one theme */
export function colorTree(mode: ColorMode): ColorTree {
  const p = PALETTES[mode];
  return {
    bg: { DEFAULT: p.bg, panel: p.bg, subtle: p.bgSubtle, muted: p.bgMuted, emphasized: p.bgEmphasized },
    fg: { DEFAULT: p.fg, muted: p.fgMuted, subtle: p.fgSubtle, label: p.fgLabel, important: p.fg, error: p.red },
    border: { DEFAULT: p.border, emphasized: p.borderEmphasized },
    gray: {
      contrast: p.bg,
      fg: p.fg,
      subtle: p.bgSubtle,
      muted: p.bgMuted,
      emphasized: p.bgEmphasized,
      solid: p.fg,
      focusRing: p.fgSubtle,
      border: p.borderEmphasized,
    },
    brand: accentNode(p.brand, p.onAccent),
    red: accentNode(p.red, p.onAccent),
    green: accentNode(p.green, p.onAccent),
    blue: accentNode(p.blue, p.onAccent),
    orange: accentNode(p.orange, p.onAccent),
    purple: accentNode(p.purple, p.onAccent),
    yellow: accentNode(p.yellow, p.onYellow, p.yellowFg),
  };
}
