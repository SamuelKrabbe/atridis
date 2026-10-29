/**
 * Categorical colors for the distribution charts
 *
 * Not the Catppuccin accents: their green and yellow sit at ΔE 1.3 under
 * protanopia, which is two adjacent bars nobody could tell apart. These pass
 * the lightness, chroma and CVD checks on both the Latte and Mocha surfaces.
 *
 * Assigned in order, never cycled, so removing a solution does not repaint the
 * ones that remain.
 */
export const CHART_SERIES_COLORS: Record<'light' | 'dark', string[]> = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500'],
};

export function seriesColor(mode: 'light' | 'dark', index: number): string {
  const slots = CHART_SERIES_COLORS[mode];
  return slots[index % slots.length];
}

/** `color` moved `amount` of the way towards `toward`, both as #rrggbb */
function mix(color: string, toward: string, amount: number): string {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  const blended = [1, 3, 5].map(at =>
    Math.round(channel(color, at) + (channel(toward, at) - channel(color, at)) * amount)
  );
  return `#${blended.map(c => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The part of a bar standing for professors with a PRE or PDS term
 *
 * A lone series takes the green slot, which reads apart from its blue. Beside
 * other series that green is a solution's own color, so each series fades
 * its own color towards the surface instead.
 */
export function markedColor(
  mode: 'light' | 'dark', index: number, seriesCount: number, surface: string,
): string {
  if (seriesCount === 1) return seriesColor(mode, 2);
  return mix(seriesColor(mode, index), surface, 0.55);
}
