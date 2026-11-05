/**
 * Cores das séries dos gráficos de distribuição, validadas para daltonismo na
 * ordem em que um bin as dispõe. As cores 2 e 4 são próximas isoladamente: com
 * quatro séries, a legenda é obrigatória.
 */
export const CHART_SERIES_COLORS: Record<'light' | 'dark', string[]> = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500'],
};

export function seriesColor(mode: 'light' | 'dark', index: number): string {
  const slots = CHART_SERIES_COLORS[mode];
  return slots[index % slots.length];
}
