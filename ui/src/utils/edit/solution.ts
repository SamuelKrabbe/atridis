import { toCSV } from '@/utils/csv';
import { parseCSV } from '@/utils/solverResult';
import { classKey, type EditModel } from '@/utils/edit/model';

/** Headers of the solution CSV: the solve result's solution table, and what `fixed` takes */
const COLUMNS = ['Semestre', 'Disciplina', 'Turma', 'Professor atribuído'] as const;

/** A solution that does not describe the instance the editor loaded */
export class SolutionMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SolutionMismatchError';
  }
}

/**
 * The assignment a solution CSV describes, indexed by class.
 *
 * Throws a SolutionMismatchError when a row names a class or professor the
 * instance does not have, or a class is left without a professor.
 */
export function parseSolution(model: EditModel, csv: string): string[] {
  const assignment: (string | null)[] = model.classes.map(() => null);
  for (const row of parseCSV(csv)) {
    const key = classKey(Number(row[COLUMNS[0]]), row[COLUMNS[1]], Number(row[COLUMNS[2]]));
    const c = model.classByKey.get(key);
    const alias = row[COLUMNS[3]];
    if (!c) {
      throw new SolutionMismatchError(
        `A solução cita a turma ${row[COLUMNS[1]]} ${row[COLUMNS[2]]} do semestre `
        + `${row[COLUMNS[0]]}, que não existe nos dados.`,
      );
    }
    if (!model.professorByAlias.has(alias)) {
      throw new SolutionMismatchError(`A solução cita o professor ${alias}, que não existe nos dados.`);
    }
    assignment[c.id] = alias;
  }
  const missing = model.classes.find(c => assignment[c.id] === null);
  if (missing) {
    throw new SolutionMismatchError(
      `A solução não atribui a turma ${missing.label} do semestre ${missing.semester}.`,
    );
  }
  return assignment as string[];
}

/**
 * An assignment as the solution CSV, in class order. `only` keeps just those
 * classes; an empty result is an empty string, which no endpoint should be sent.
 */
export function solutionCsv(
  model: EditModel, assignment: string[], only?: ReadonlySet<number>,
): string {
  const rows = model.classes
    .filter(c => !only || only.has(c.id))
    .map(c => ({
      [COLUMNS[0]]: c.semester,
      [COLUMNS[1]]: c.discipline,
      [COLUMNS[2]]: c.number,
      [COLUMNS[3]]: assignment[c.id],
    }));
  return toCSV(rows, COLUMNS);
}
