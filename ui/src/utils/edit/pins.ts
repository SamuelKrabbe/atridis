import type { ApiProblem } from '@/types/solver';
import type { EditModel } from '@/utils/edit/model';

/** Problema que culpa as turmas fixadas por uma execução inviável */
export const PIN_CONFLICT = 'FIX';

/** Turmas fixadas que um problema FIX aponta, pelas linhas de Turmas */
export function conflictingPins(
  model: EditModel, problems: ApiProblem[] | null, pins: ReadonlySet<number>,
): number[] {
  const byLine = new Map(model.classes.map(c => [c.line, c.id]));
  const found = new Set<number>();
  for (const problem of problems ?? []) {
    if (problem.code !== PIN_CONFLICT) continue;
    for (const target of problem.targets) {
      if (target.sheet !== 'classes' || target.line === null) continue;
      const id = byLine.get(target.line);
      if (id !== undefined && pins.has(id)) found.add(id);
    }
  }
  return [...found];
}
