import { describe, expect, it } from 'vitest';
import { buildBins, markedKey, seriesKey, toChartRows } from '@/utils/histograms';

describe('toChartRows', () => {
  it('splits each bin so its two parts stack into the total', () => {
    const bins = buildBins([{ name: 'A', values: [2, 2, 3], marked: [2] }], null);
    const rows = toChartRows(bins, ['A'], false);

    expect(rows.map(row => row[seriesKey(0)])).toEqual([1, 1]);
    expect(rows.map(row => row[markedKey(0)])).toEqual([1, 0]);
  });
});
