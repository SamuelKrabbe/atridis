import { describe, expect, it } from 'vitest';
import { CASES, CONTEXT } from '@/utils/edit/formulas.fixture';
import { buildModel } from '@/utils/edit/model';
import { SolutionMismatchError, parseSolution, solutionCsv } from '@/utils/edit/solution';

const model = buildModel(CONTEXT);
const assign = CASES.solver.assign;

/** As linhas do CSV, sem cabeçalho nem linha final vazia, e o separador usado */
function rowsOf(csv: string): { head: string; rows: string[]; eol: string } {
  const eol = csv.includes('\r\n') ? '\r\n' : '\n';
  const [head, ...rows] = csv.split(eol).filter(line => line !== '');
  return { head, rows, eol };
}

describe('parseSolution', () => {
  it('reads back what solutionCsv wrote', () => {
    expect(parseSolution(model, solutionCsv(model, assign))).toEqual(assign);
  });

  it('refuses a class that appears in two rows', () => {
    const { head, rows, eol } = rowsOf(solutionCsv(model, assign));
    const duplicated = [head, ...rows, rows[0]].join(eol);
    expect(() => parseSolution(model, duplicated)).toThrow(SolutionMismatchError);
    expect(() => parseSolution(model, duplicated)).toThrow('mais de uma vez');
  });

  it('refuses a class without a professor', () => {
    const { head, rows, eol } = rowsOf(solutionCsv(model, assign));
    expect(() => parseSolution(model, [head, ...rows.slice(0, -1)].join(eol))).toThrow('não atribui a turma');
  });

  it('refuses a professor the instance does not have', () => {
    const { head, rows, eol } = rowsOf(solutionCsv(model, assign));
    const csv = [head, rows[0].replace(/,[A-G]$/, ',Z'), ...rows.slice(1)].join(eol);
    expect(() => parseSolution(model, csv)).toThrow('professor Z');
  });
});
