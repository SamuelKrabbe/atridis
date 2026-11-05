import { describe, expect, it } from 'vitest';
import type { ApiProblem, ApiTarget } from '@/types/solver';
import { buildModel } from '@/utils/edit/model';
import { conflictingPins } from '@/utils/edit/pins';
import type { EditClass } from '@/utils/edit/types';

function klass(line: number, number: number): EditClass {
  return {
    line, semester: 1, discipline: 'DA', discipline_name: 'Disciplina A', number, hours: 4,
    shift: 'M', pds: false, preassigned: null, weights: { A: 1 },
  };
}

// Linhas fora da ordem de posição, como uma planilha Turmas ordenada diferente do contexto daria.
const MODEL = buildModel({
  scale: 100, semesters: [1, 2], max_pds: 1, professors: [],
  classes: [klass(4, 1), klass(2, 2), klass(3, 3)],
});

function target(sheet: ApiTarget['sheet'], line: number | null): ApiTarget {
  return { sheet, line, column: null, row_key: null, col_key: null };
}

function problem(code: string, targets: ApiTarget[]): ApiProblem {
  return { code, problem: 'x', fix: null, message: 'x', targets };
}

describe('conflictingPins', () => {
  it('finds a blamed class by its line, not by its position', () => {
    const problems = [problem('FIX', [target('classes', 2), target('professors', 5)])];
    expect(conflictingPins(MODEL, problems, new Set([1]))).toEqual([1]);
  });

  it('ignores other codes, other sheets and classes nobody pinned', () => {
    const problems = [
      problem('R3', [target('classes', 4)]),
      problem('FIX', [target('professors', 4), target('classes', 3)]),
    ];
    expect(conflictingPins(MODEL, problems, new Set([0]))).toEqual([]);
  });

  it('names a class once however many problems blame it', () => {
    const blame = problem('FIX', [target('classes', 4)]);
    expect(conflictingPins(MODEL, [blame, blame], new Set([0]))).toEqual([0]);
  });

  it('finds nothing without problems', () => {
    expect(conflictingPins(MODEL, null, new Set([0]))).toEqual([]);
  });
});
