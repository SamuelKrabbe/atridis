import type { EditModel, ModelClass, ModelProfessor } from '@/utils/edit/model';

/** Filtro da lista de professores */
export type ProfessorFilter = 'all' | 'open' | 'problems' | 'changed';

const CLASS_MATCH_LIMIT = 12;

/** Turmas cuja disciplina começa com a primeira palavra e cujo número é a segunda, p. ex. "BD 2" */
export function matchClasses(model: EditModel, query: string): ModelClass[] {
  const text = query.trim().toUpperCase();
  if (!text) return [];
  const [discipline, number] = text.split(/\s+/);
  return model.classes
    .filter(c => c.discipline.toUpperCase().startsWith(discipline)
      && (!number || String(c.number) === number))
    .slice(0, CLASS_MATCH_LIMIT);
}

/** Professores cujo alias ou nome contém a busca; todos para uma busca vazia */
export function matchProfessors(model: EditModel, query: string): ModelProfessor[] {
  const text = query.trim().toLowerCase();
  return model.professors.filter(
    p => !text || p.alias.toLowerCase().includes(text) || p.name.toLowerCase().includes(text),
  );
}

/** Professores que têm, ou tinham originalmente, uma turma que mudou de professor */
export function touchedAliases(assign: string[], original: string[]): Set<string> {
  const touched = new Set<string>();
  assign.forEach((alias, id) => {
    if (alias === original[id]) return;
    touched.add(alias);
    touched.add(original[id]);
  });
  return touched;
}
