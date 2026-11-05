import { describe, expect, it } from 'vitest';
import type { Discipline, Professor } from '@/types';
import { datasetCounts } from '@/utils/dataReadiness';

const prof = (alias: string) => ({ Abreviação: alias }) as Professor;
const disc = (alias: string) => ({ Abreviação: alias }) as Discipline;

describe('datasetCounts', () => {
  it('counts the rows of each sheet', () => {
    const counts = datasetCounts({
      professors: [prof('A'), prof('B')],
      disciplines: [disc('X')],
      classes: [],
      preferences: [],
      eligibility: {},
    });
    expect(counts).toEqual({
      professors: 2, disciplines: 1, classes: 0, preferences: 0, eligibility: 0,
    });
  });

  it('counts only marks between loaded professors and disciplines', () => {
    const counts = datasetCounts({
      professors: [prof('A')],
      disciplines: [disc('X'), disc('Y')],
      classes: [],
      preferences: [],
      eligibility: { A: { X: 1, Y: 1, GONE: 1 }, REMOVED: { X: 1 } },
    });
    expect(counts.eligibility).toBe(2);
  });
});
