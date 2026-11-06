import type { Class, Discipline, Preference, Professor } from '@/types';

// Lidas por posição e gravadas nesta ordem, nunca pelo cabeçalho, como na API: um
// cabeçalho renomeado não pode esvaziar uma coluna que a API ainda aceita.

/** Colunas de Professors, na ordem do CSV */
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

/** Colunas de Disciplines, na ordem do CSV */
export const DISCIPLINE_COLUMNS = [
  'Nome', 'Abreviação', 'CH',
] as const satisfies readonly (keyof Discipline)[];

/** Colunas de Classes, na ordem do CSV */
export const CLASS_COLUMNS = [
  'Semestre', 'Disciplina', 'Turma', 'Turno', 'Cursos', 'Professor pré-atribuído',
] as const satisfies readonly (keyof Class)[];

/** Colunas de Preferences, na ordem do CSV */
export const PREFERENCE_COLUMNS = [
  'Professor', 'Semestre', 'Disciplina', 'Turma', 'Preferência',
] as const satisfies readonly (keyof Preference)[];

/** Colunas que guardam texto, mesmo quando a célula parece um número */
export const TEXT_COLUMNS: ReadonlySet<string> = new Set<string>([
  'Nome', 'Abreviação', 'Categoria',
  'Disciplina', 'Turno', 'Cursos', 'Professor pré-atribuído',
  'Professor',
]);
