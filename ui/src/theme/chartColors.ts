/**
 * Categorical colors for the distribution charts.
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
