import type { EditClass, EditContext, EditProfessor } from '@/utils/edit/types';

/** Nome por extenso de cada código de turno da planilha Turmas */
export const SHIFT_LABELS: Record<string, string> = {
  M: 'Manhã', T: 'Tarde', N: 'Noite', I: 'Integral',
};

/** Um professor de /edit/context, com os limites derivados para as telas */
export interface ModelProfessor extends EditProfessor {
  /** Soma de STL_min nos dois semestres, em horas */
  annualMin: number;
  /** Mínimo anual mais TO_max, em horas */
  maxLoad: number;
  /** `true` se está em P_otm; vem de `in_objectives`, nunca recalculado aqui */
  inObjectives: boolean;
}

/** Uma turma de /edit/context, com id e rótulo */
export interface ModelClass extends EditClass {
  /** Posição no contexto, pela qual uma atribuição indexa as turmas */
  id: number;
  /** Disciplina e número, p. ex. "BD 2" */
  label: string;
}

/**
 * A instância indexada para as telas. Uma atribuição é um `string[]` de
 * aliases de professor indexado por `ModelClass.id`.
 */
export interface EditModel {
  /** Escala inteira do otimizador para W_p */
  scale: number;
  semesters: number[];
  maxPds: number;
  professors: ModelProfessor[];
  classes: ModelClass[];
  professorByAlias: ReadonlyMap<string, ModelProfessor>;
  classByKey: ReadonlyMap<string, ModelClass>;
}

/** Chave pela qual uma linha de solução encontra sua turma */
export function classKey(semester: number, discipline: string, number: number): string {
  return `${semester}|${discipline}|${number}`;
}

/** Indexa o contexto de /edit/context e deriva o que as telas usam */
export function buildModel(context: EditContext): EditModel {
  const professors: ModelProfessor[] = context.professors.map(p => {
    const annualMin = p.min_load.reduce((sum, hours) => sum + hours, 0);
    return {
      ...p,
      annualMin,
      maxLoad: annualMin + p.max_overload,
      inObjectives: p.in_objectives,
    };
  });
  const classes: ModelClass[] = context.classes.map((c, id) => ({
    ...c, id, label: `${c.discipline} ${c.number}`,
  }));
  return {
    scale: context.scale,
    semesters: context.semesters,
    maxPds: context.max_pds,
    professors,
    classes,
    professorByAlias: new Map(professors.map(p => [p.alias, p])),
    classByKey: new Map(classes.map(c => [classKey(c.semester, c.discipline, c.number), c])),
  };
}
