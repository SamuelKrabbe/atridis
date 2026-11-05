import { describe, expect, it } from 'vitest';
import { isChartFormat, resultExportGroups } from '@/utils/exportAll';

describe('resultExportGroups', () => {
  it('puts sheets and charts in separate groups with distinct formats', () => {
    const groups = resultExportGroups();
    expect(groups.map(group => group.label)).toEqual(['Planilhas', 'Gráficos']);
    const values = groups.flatMap(group => group.formats.map(format => format.value));
    expect(new Set(values).size).toBe(values.length);
    expect(groups.every(group => group.unavailable === undefined)).toBe(true);
  });

  it('marks only the charts unavailable when given a reason', () => {
    const [sheets, charts] = resultExportGroups('sem gráficos');
    expect(sheets.unavailable).toBeUndefined();
    expect(charts.unavailable).toBe('sem gráficos');
  });
});

describe('isChartFormat', () => {
  it('tells chart formats from sheet formats', () => {
    expect(['csv', 'json', 'png', 'svg'].map(f => isChartFormat(f as 'csv'))).toEqual([false, false, true, true]);
  });
});
