import type { Class, Discipline, Preference, Professor } from '@/types';

// Read by position and written in this order, never matched by header, like
// the API: a reworded header must not empty a column the API still accepts.

/** Professors columns, in CSV order */
export const PROFESSOR_COLUMNS = [
  'Nome',
  'Abreviação',
  'Categoria',
  'Ativo semestre 1',
  'Ativo semestre 2',
  'CH mínima semestre 1',
  'CH mínima semestre 2',
  'CH excedente ano máxima',
  'Desbalanceamento máximo',
  'Repetição ano máxima',
] as const satisfies readonly (keyof Professor)[];

/** Disciplines columns, in CSV order */
export const DISCIPLINE_COLUMNS = [
  'Nome', 'Abreviação', 'CH',
] as const satisfies readonly (keyof Discipline)[];

/** Classes columns, in CSV order */
export const CLASS_COLUMNS = [
  'Semestre', 'Disciplina', 'Turma', 'Turno', 'Cursos', 'Professor pré-atribuído',
] as const satisfies readonly (keyof Class)[];

/** Preferences columns, in CSV order */
export const PREFERENCE_COLUMNS = [
  'Professor', 'Semestre', 'Disciplina', 'Turma', 'Preferência',
] as const satisfies readonly (keyof Preference)[];
