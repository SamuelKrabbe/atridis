import { describe, expect, it } from 'vitest';
import { checkConsistency } from '@/utils/edit/consistency';
import { CASES, CONTEXT } from '@/utils/edit/formulas.fixture';
import { buildModel } from '@/utils/edit/model';
import REPORT from '@/utils/edit/reportColumns.json';

const model = buildModel(CONTEXT);
const solver = CASES.solver;
const COLUMN = REPORT.professorColumns;

const globalCsv = (wrong: Partial<Record<'1' | '2' | '3' | '4', number>> = {}): string => [
  'Métrica,Valor',
  ...REPORT.objectiveRows.map((row, index) => {
    const key = String(index + 1) as '1' | '2' | '3' | '4';
    return `${row},${wrong[key] ?? solver.objectives[key]}`;
  }),
].join('\n');

/** O relatório de professores do otimizador, escrito a partir dos valores de `reference()` */
function professorCsv(change: (alias: string, row: Record<string, string>) => void = () => {}): string {
  const columns = Object.values(COLUMN);
  const rows = Object.entries(solver.professors).map(([alias, p]) => {
    const [first, ...rest] = p.nCell === null ? [''] : p.nCell.split(' + ');
    const row: Record<string, string> = {
      [COLUMN.professor]: alias,
      [COLUMN.load1]: String(p.load[0]),
      [COLUMN.load2]: String(p.load[1]),
      [COLUMN.loadMean]: String(p.total / 2),
      [COLUMN.delta]: String(Math.abs(p.load[0] - p.load[1])),
      [COLUMN.weight]: p.W === null ? '' : String(p.W),
      [COLUMN.disciplines]: first,
      [COLUMN.preassigned]: String(rest.find(term => term !== 'PDS') ?? 0),
      [COLUMN.pds]: p.nCell !== null && rest.includes('PDS') ? '1' : '0',
    };
    change(alias, row);
    return columns.map(column => row[column]).join(',');
  });
  return [columns.join(','), ...rows].join('\n');
}

describe('checkConsistency', () => {
  it('finds nothing when the editor agrees with the optimizer reports', () => {
    expect(checkConsistency(model, solver.assign, globalCsv(), professorCsv())).toEqual([]);
  });

  it('names the professor and column of a figure that differs', () => {
    const found = checkConsistency(
      model, solver.assign, globalCsv(),
      professorCsv((alias, row) => { if (alias === 'B') row[COLUMN.load1] = '99'; }),
    );
    expect(found).toHaveLength(1);
    expect(found[0].what).toBe(`B: ${COLUMN.load1}`);
    expect(found[0].solver).toBe('99');
  });

  it('finds a global objective that differs', () => {
    const found = checkConsistency(model, solver.assign, globalCsv({ 4: 9 }), professorCsv());
    expect(found.map(d => d.what)).toEqual(['Equilíbrio da fragmentação (objetivo 4)']);
  });

  it('counts a missing professor row as a discrepancy', () => {
    const lines = professorCsv().split('\n').filter(line => !line.startsWith('G,'));
    const found = checkConsistency(model, solver.assign, globalCsv(), lines.join('\n'));
    expect(found.map(d => d.what)).toEqual(['G: linha do relatório']);
  });

  it('counts a rule violated by the supposedly original solution', () => {
    const broken = CASES['breaks-R7'].assign;
    const found = checkConsistency(model, broken, globalCsv(), professorCsv());
    expect(found.some(d => d.what === 'A: R7 na solução original')).toBe(true);
  });
});
