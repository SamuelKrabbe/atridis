import type { Content } from '@/types/solver';
import { parseCSV, toCSVString } from '@/utils/solverResult';
import { fmt } from '@/utils/edit/format';
import type { EditModel } from '@/utils/edit/model';
import { ROUNDING, allStats, objectives, type ProfStats } from '@/utils/edit/stats';

/*
 * The editor recomputes loads, W_p, N_p, the four objectives and the R3-R7
 * rules in TypeScript, while the solver defines them in Python. Two copies of
 * a rule drift apart without anyone touching either, and a drifted editor
 * would show a coordinator numbers the optimizer never produced. This module
 * is the runtime guard: it scores the solution the solver returned with the
 * editor's own functions and compares the outcome with the solver's reports.
 *
 * Its server-side counterpart is api/tests/test_edit_formulas.py. When either
 * fails, fix ui/src/utils/edit/* and the Python side together.
 */

/** One figure the editor and the optimizer report differently */
export interface Discrepancy {
  /** pt-BR: what was compared, naming the professor where there is one */
  what: string;
  /** The editor's value as shown */
  editor: string;
  /** The optimizer's value as its report shows it */
  solver: string;
}

/** Labels of the four objectives in the Global Results table (`Valor final obj N (label)`) */
const OBJECTIVE_ROWS: { key: string; label: string; name: string; digits: number }[] = [
  { key: '1', label: 'Satisfação global', name: 'Satisfação', digits: ROUNDING.decimals },
  { key: '2', label: 'Equilíbrio da satisfação', name: 'Equilíbrio da satisfação', digits: ROUNDING.decimals },
  { key: '3', label: 'Fragmentação global', name: 'Fragmentação', digits: ROUNDING.decimals },
  { key: '4', label: 'Equilíbrio da fragmentação', name: 'Fragmentação máxima', digits: ROUNDING.integerDecimals },
];

/** Exact headers of the professor report that the editor also computes */
const COLUMN = {
  professor: 'Professor',
  load1: 'Carga horária atribuída — semestre 1 (STL_p1)',
  load2: 'Carga horária atribuída — semestre 2 (STL_p2)',
  loadMean: 'Carga horária atribuída — média',
  delta: 'Desbalanceamento (Δ_p)',
  weight: 'Peso anual médio (W_p)',
  disciplines: 'Disciplinas diferentes (N_p)',
  preassigned: 'Disciplinas pré-atribuídas (pre_p)',
  pds: 'Leciona PDS (PDS_p)',
} as const;

const ABSENT = 'ausente no relatório';

/** A cell as a number, null when blank, NaN when it is not a number */
function cellNumber(raw: string | undefined): number | null {
  if (raw === undefined) return Number.NaN;
  if (raw.trim() === '') return null;
  return Number(raw);
}

/** Pushes a discrepancy when the two figures read differently with `digits` decimals */
function compare(
  found: Discrepancy[], what: string, editor: number | null, reported: string | undefined,
  digits: number,
): void {
  const solver = cellNumber(reported);
  const same = solver === null ? editor === null : (
    editor !== null && !Number.isNaN(solver) && fmt(editor, digits) === fmt(solver, digits)
  );
  if (same) return;
  found.push({
    what,
    editor: fmt(editor, digits),
    solver: solver === null ? '—' : Number.isNaN(solver) ? (reported ?? ABSENT) : fmt(solver, digits),
  });
}

/** The figures the professor report carries, as the editor computes them */
function expectedRow(
  model: EditModel, alias: string, s: ProfStats,
): Record<Exclude<keyof typeof COLUMN, 'professor'>, [number | null, number]> {
  const [first, second] = model.semesters;
  const active = model.professorByAlias.get(alias)!.active.some(Boolean);
  return {
    load1: [s.load[first], 0],
    load2: [s.load[second], 0],
    loadMean: [s.total / 2, ROUNDING.decimals],
    delta: [s.delta, 0],
    weight: [s.W, ROUNDING.decimals],
    // The solver builds no N_p for a professor active in no semester.
    disciplines: [active ? s.N : null, 0],
    preassigned: [s.pre, 0],
    pds: [s.pds ? 1 : 0, 0],
  };
}

/**
 * Differences between the editor's reading of the original solution and the
 * solver's reports, empty when they agree.
 *
 * Compares what each report shows, rounded as shown: the four
 * `Valor final obj N (...)` rows of the global results (objective 4 as an
 * integer), and for every professor the loads per semester and their mean,
 * Δ_p, W_p, N_p, pre_p and PDS_p of the professor report. The solver's
 * output satisfies every hard rule, so any R3-R7 breach the editor finds in it
 * is a difference too. A missing row or column counts as a difference.
 */
export function checkConsistency(
  model: EditModel,
  original: string[],
  globalResults: Content,
  professorResults: Content,
): Discrepancy[] {
  const found: Discrepancy[] = [];
  const stats = allStats(model, original);
  const result = objectives(model, stats);
  const editorValue: Record<string, number | null> = {
    '1': result.wMean, '2': result.wMin, '3': result.nMean, '4': result.nMax,
  };

  const reported = new Map<string, string>();
  for (const row of parseCSV(toCSVString(globalResults))) reported.set(row['Métrica'], row['Valor']);
  for (const { key, label, name, digits } of OBJECTIVE_ROWS) {
    compare(
      found, `${name} (objetivo ${key})`, editorValue[key],
      reported.get(`Valor final obj ${key} (${label})`), digits,
    );
  }

  const rows = new Map<string, Record<string, string>>();
  for (const row of parseCSV(toCSVString(professorResults))) rows.set(row[COLUMN.professor], row);
  for (const p of model.professors) {
    const row = rows.get(p.alias);
    if (!row) {
      found.push({ what: `${p.alias}: linha do relatório`, editor: 'presente', solver: ABSENT });
      continue;
    }
    const s = stats.get(p.alias)!;
    const expected = expectedRow(model, p.alias, s);
    for (const [field, [value, digits]] of Object.entries(expected)) {
      const column = COLUMN[field as keyof typeof expected];
      compare(found, `${p.alias}: ${column}`, value, row[column], digits);
    }
    for (const problem of s.problems) {
      found.push({
        what: `${p.alias}: ${problem.code} na solução original`,
        editor: problem.text,
        solver: 'nenhuma violação',
      });
    }
  }
  return found;
}
