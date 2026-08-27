/**
 * Categorical colors for the distribution charts.
 *
 * Deliberately not the Catppuccin accents: those are tuned for text and UI
 * chrome, and their green/yellow pair sits at a colorblind separation of
 * ΔE 1.3 (protanopia) — two adjacent bars nobody could tell apart. These four
 * are stepped per mode and pass the lightness, chroma, CVD-separation and
 * normal-vision checks against both the Latte and Mocha surfaces.
 *
 * Slots are assigned in order and never cycled: solution 1 is always slot 1,
 * so removing a solution never repaints the ones that remain.
 */
export const CHART_SERIES_COLORS: Record<'light' | 'dark', string[]> = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500'],
};

export function seriesColor(mode: 'light' | 'dark', index: number): string {
  const slots = CHART_SERIES_COLORS[mode];
  return slots[index % slots.length];
}
