import type { EditModel, ModelClass, ModelProfessor } from '@/utils/edit/model';

/** Which professors the list shows */
export type ProfessorFilter = 'all' | 'open' | 'problems' | 'changed';

/** Most classes the list offers for one query */
const CLASS_MATCH_LIMIT = 12;

/** Classes whose discipline starts with the first word and whose number is the second, e.g. "BD 2" */
export function matchClasses(model: EditModel, query: string): ModelClass[] {
  const text = query.trim().toUpperCase();
  if (!text) return [];
  const [discipline, number] = text.split(/\s+/);
  return model.classes
    .filter(c => c.discipline.toUpperCase().startsWith(discipline)
      && (!number || String(c.number) === number))
    .slice(0, CLASS_MATCH_LIMIT);
}

/** Professors whose alias or name contains the query; all of them for an empty one */
export function matchProfessors(model: EditModel, query: string): ModelProfessor[] {
  const text = query.trim().toLowerCase();
  return model.professors.filter(
    p => !text || p.alias.toLowerCase().includes(text) || p.name.toLowerCase().includes(text),
  );
}

/** Everyone who holds, or originally held, a class that has changed hands */
export function touchedAliases(assign: string[], original: string[]): Set<string> {
  const touched = new Set<string>();
  assign.forEach((alias, id) => {
    if (alias === original[id]) return;
    touched.add(alias);
    touched.add(original[id]);
  });
  return touched;
}
