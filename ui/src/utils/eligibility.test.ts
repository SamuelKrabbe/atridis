import { describe, expect, it } from 'vitest';
import { buildEligibilityCSV, parseEligibilityCSV } from '@/utils/eligibility';

describe('buildEligibilityCSV', () => {
  it('writes an empty first header cell and a mark only where eligible', () => {
    const csv = buildEligibilityCSV({ ANA: { D1: 1 } }, ['ANA', 'BIA'], ['D1', 'D2']);
    expect(csv).toBe(',D1,D2\nANA,1,\nBIA,,');
  });

  it('quotes cells that hold a comma, a quote or a line break', () => {
    const csv = buildEligibilityCSV({}, ['Silva, J.'], ['A"B', 'C\nD']);
    expect(csv).toBe(',"A""B","C\nD"\n"Silva, J.",,');
  });
});

describe('parseEligibilityCSV', () => {
  it('reads the format buildEligibilityCSV writes, quoted cells included', () => {
    const matrix = { 'Silva, J.': { 'A"B': 1 as const }, BIA: {} };
    const csv = buildEligibilityCSV(matrix, ['Silva, J.', 'BIA'], ['A"B', 'C']);
    expect(parseEligibilityCSV(csv)).toEqual(matrix);
  });

  it('keeps leading zeros in the aliases', () => {
    expect(parseEligibilityCSV(',007\n001,1\n')).toEqual({ '001': { '007': 1 } });
  });

  it('counts only the number 1, as 1 or 1.0', () => {
    expect(parseEligibilityCSV(',A,B,C,D\nP,1,0,x,1.0\n')).toEqual({ P: { A: 1, D: 1 } });
  });

  it('refuses a file with no header, no discipline column or no professor row', () => {
    expect(() => parseEligibilityCSV('')).toThrow('O arquivo está vazio.');
    expect(() => parseEligibilityCSV('A\n1\n')).toThrow('uma coluna para cada disciplina');
    expect(() => parseEligibilityCSV(',A\n')).toThrow('nenhuma linha de professor');
  });
});
