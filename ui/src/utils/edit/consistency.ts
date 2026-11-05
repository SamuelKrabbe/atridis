import type { Content } from '@/types/solver';
import { parseCSV, toCSVString } from '@/utils/solverResult';
import { fmt } from '@/utils/edit/format';
import REPORT from '@/utils/edit/reportColumns.json';
import type { EditModel } from '@/utils/edit/model';
import { OBJECTIVES, ROUNDING, allStats, objectives, type ProfStats } from '@/utils/edit/stats';

/*
 * Guarda em tempo de execução: o editor recalcula cargas, W_p, N_p, os quatro
 * objetivos e R3–R7 em TypeScript, e uma cópia que divirja do Python mostraria
 * números que o otimizador nunca produziu. Aqui a solução do otimizador é
 * pontuada pelo editor e comparada com os relatórios dele.
 *
 * Contraparte no servidor: api/tests/test_edit_formulas.py. Se uma das duas
 * falhar, corrija ui/src/utils/edit/* e o lado Python juntos.
 */

/** Um valor em que editor e otimizador discordam */
export interface Discrepancy {
  /** pt-BR: o que foi comparado, nomeando o professor se houver */
  what: string;
  /** Valor do editor, como exibido */
  editor: string;
  /** Valor do relatório do otimizador, como exibido */
  solver: string;
}

// Cabeçalhos e nomes de linha exatos do relatório. Ficam em JSON para que
// api/tests/test_editor_report_columns.py prenda o Reporter a eles: renomear só um lado
// acusaria divergência em todo professor.
const COLUMN = REPORT.professorColumns;

const ABSENT = 'ausente no relatório';

/** Célula como número: null se vazia, NaN se ausente ou não numérica */
function cellNumber(raw: string | undefined): number | null {
  if (raw === undefined) return Number.NaN;
  if (raw.trim() === '') return null;
  return Number(raw);
}

/** Registra divergência quando os valores diferem com `digits` casas decimais */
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

/** As colunas do relatório de professores, calculadas pelo editor */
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
    // O otimizador não define N_p para um professor inativo nos dois semestres.
    disciplines: [active ? s.N : null, 0],
    preassigned: [s.pre, 0],
    pds: [s.pds ? 1 : 0, 0],
  };
}

/**
 * Divergências entre o editor e os relatórios do otimizador para a solução
 * original; vazio quando concordam.
 *
 * Compara valores arredondados como exibidos: as quatro linhas `Valor final obj
 * N (...)` dos resultados globais e, por professor, as colunas de
 * `reportColumns.json`. A saída do otimizador cumpre toda regra rígida, então
 * qualquer violação R3–R7 que o editor ache nela também conta. Linha ou coluna
 * ausente conta como divergência.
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

  const reported = new Map<string, string>();
  for (const row of parseCSV(toCSVString(globalResults))) reported.set(row['Métrica'], row['Valor']);
  OBJECTIVES.forEach(({ key, label, digits }, index) => {
    compare(
      found, `${label} (objetivo ${index + 1})`, result[key],
      reported.get(REPORT.objectiveRows[index]), digits,
    );
  });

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
