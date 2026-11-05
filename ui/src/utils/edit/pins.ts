import type { ApiProblem } from '@/types/solver';
import type { EditModel } from '@/utils/edit/model';

/** Rule code of a problem that blames the pinned classes for an infeasible run */
const PIN_CONFLICT = 'FIX';

/** The pinned classes a pin-conflict problem names, through the Turmas rows it points at */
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
