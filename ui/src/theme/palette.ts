export type ColorMode = 'light' | 'dark';

export type Palette = {
  bg: string;
  bgSubtle: string;
  bgMuted: string;
  bgEmphasized: string;
  fg: string;
  fgMuted: string;
  fgSubtle: string;
  /** Rótulos pequenos em monoespaçada e títulos de seção */
  fgLabel: string;
  border: string;
  borderEmphasized: string;
  /** Texto sobre um destaque sólido */
  onAccent: string;
  brand: string;
  red: string;
  green: string;
  blue: string;
  orange: string;
  purple: string;
  yellow: string;
  /** Amarelo para texto: o sólido fica ilegível no fundo claro */
  yellowFg: string;
  /** Texto sobre o amarelo sólido, onde `onAccent` fica ilegível no tema claro */
  onYellow: string;
};

/**
 * Todo destaque atinge 4,5:1 tanto como texto sobre `bg`/`bgSubtle` quanto sob
 * seu texto `onAccent`. Mantenha isso ao alterar um.
 */
export const PALETTES: Record<ColorMode, Palette> = {
  light: {
    bg: '#fdfbf7',
    bgSubtle: '#f7f4ee',
    bgMuted: '#eeeae2',
    bgEmphasized: '#e1dbd0',
    fg: '#2e2a26',
    fgMuted: '#6b635a',
    fgSubtle: '#746d63',
    fgLabel: '#6b635a',
    border: '#e7e2da',
    borderEmphasized: '#d2ccc0',
    onAccent: '#ffffff',
    brand: '#4e6e55',
    red: '#b42318',
    green: '#1f7a3d',
    blue: '#2a62b8',
    orange: '#b5470b',
    purple: '#6e4bb5',
    yellow: '#c98a00',
    yellowFg: '#8a5c00',
    onYellow: '#2e2a26',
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

/** Tokens semânticos de cor do Chakra para um tema */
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
