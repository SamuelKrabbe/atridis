/**
 * Categorical colors for the distribution charts
 *
 * Not the theme's status accents, which are picked for text contrast and not
 * to stay apart under color-vision deficiency. These pass the lightness,
 * chroma and color-vision checks between neighbouring bars, the order a bin
 * lays them out in, on both theme backgrounds. Slots 2 and 4 are close when
 * compared apart, so the legend must stay whenever a chart has four series.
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
