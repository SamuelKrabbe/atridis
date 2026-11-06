import { toCSV } from '@/utils/csv';
import { parseCSV } from '@/utils/solverResult';
import { classKey, type EditModel } from '@/utils/edit/model';

/** Cabeçalhos do CSV de solução, o do resultado e o que `fixed` aceita */
const COLUMNS = ['Semestre', 'Disciplina', 'Turma', 'Professor atribuído'] as const;

/** Solução que não corresponde à instância carregada no editor */
export class SolutionMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SolutionMismatchError';
  }
}

/**
 * A atribuição de um CSV de solução, indexada por turma. Lança
 * SolutionMismatchError se uma linha cita turma ou professor inexistente, se uma
 * turma aparece em mais de uma linha ou se alguma fica sem professor.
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
    if (assignment[c.id] !== null) {
      throw new SolutionMismatchError(
        `A solução atribui a turma ${c.label} do semestre ${c.semester} mais de uma vez.`,
      );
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
 * Uma atribuição como CSV de solução, na ordem das turmas; `only` filtra as
 * turmas. Sem linhas, devolve string vazia, que nenhum endpoint deve receber.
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
