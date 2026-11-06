import { describe, expect, it } from 'vitest';
import { CASES, CONTEXT } from '@/utils/edit/formulas.fixture';
import { buildModel } from '@/utils/edit/model';
import {
  ROUNDING, allStats, newProblems, nTerms, objectives, totalProblems,
} from '@/utils/edit/stats';

const model = buildModel(CONTEXT);

describe.each(Object.entries(CASES))('allStats on the %s assignment', (_name, expected) => {
  const stats = allStats(model, expected.assign);

  it.each(Object.entries(expected.professors))('computes %s as the Python reference does', (alias, want) => {
    const s = stats.get(alias)!;
    expect(model.semesters.map(semester => s.load[semester])).toEqual(want.load);
    expect(s.total).toBe(want.total);
    expect(s.W).toBe(want.W);
    // O professor inativo o ano todo não tem N_p no relatório.
    if (want.nCell !== null) expect(nTerms(s)).toBe(want.nCell);
    expect(s.problems.map(p => p.key).sort()).toEqual([...want.problems].sort());
  });

  it('computes the four objectives rounded as the reports show them', () => {
    const got = objectives(model, stats);
    const shown = (value: number | null, digits: number): number => ROUNDING.shown(value!, digits);
    expect(shown(got.wMean, ROUNDING.decimals)).toBe(expected.objectives['1']);
    expect(shown(got.wMin, ROUNDING.decimals)).toBe(expected.objectives['2']);
    expect(shown(got.nMean, ROUNDING.decimals)).toBe(expected.objectives['3']);
    expect(shown(got.nMax, ROUNDING.integerDecimals)).toBe(expected.objectives['4']);
  });

  it('counts every violated rule once', () => {
    const want = Object.values(expected.professors).reduce((sum, p) => sum + p.problems.length, 0);
    expect(totalProblems(stats)).toBe(want);
  });
});

describe('allStats reuse', () => {
  it('keeps the object of a professor whose classes did not change', () => {
    const base = allStats(model, CASES.solver.assign);
    const assign = CASES.solver.assign.slice();
    const from = assign[0];
    const to = from === 'B' ? 'C' : 'B';
    assign[0] = to;
    const next = allStats(model, assign, base);
    for (const p of model.professors) {
      const touched = p.alias === from || p.alias === to;
      expect(next.get(p.alias) === base.get(p.alias)).toBe(!touched);
    }
  });
});

describe('newProblems', () => {
  it('lists only the violations the second state adds', () => {
    const clean = allStats(model, CASES.solver.assign).get('A')!;
    const broken = allStats(model, CASES['breaks-R7'].assign).get('A')!;
    expect(newProblems(clean, broken).map(p => p.key)).toEqual(['R7-DA']);
    expect(newProblems(broken, broken)).toEqual([]);
  });
});
