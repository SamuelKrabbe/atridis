import type { EditClass, EditContext, EditProfessor } from '@/utils/edit/types';

/** Shift codes as the Turmas sheet writes them, spelled out */
export const SHIFT_LABELS: Record<string, string> = {
  M: 'Manhã', T: 'Tarde', N: 'Noite', I: 'Integral',
};

/** A professor from /edit/context, with the bounds the screens derive */
export interface ModelProfessor extends EditProfessor {
  /** Minimum load over both semesters, in hours (STL_min summed) */
  annualMin: number;
  /** Annual minimum plus the overload allowance */
  maxLoad: number;
  /**
   * In P_otm, the professors the four objectives range over: `in_objectives`
   * from /edit/context, never re-derived here
   */
  inObjectives: boolean;
}

/** A class from /edit/context, with its id and display label */
export interface ModelClass extends EditClass {
  /** Position in the context, which is how an assignment indexes classes */
  id: number;
  /** Discipline and number, e.g. "BD 2" */
  label: string;
}

/**
 * The instance with what the screens derive from it. An assignment is a
 * `string[]` of professor aliases indexed by `ModelClass.id`.
 */
export interface EditModel {
  /** The solver's integer scale for W_p */
  scale: number;
  semesters: number[];
  maxPds: number;
  professors: ModelProfessor[];
  classes: ModelClass[];
  professorByAlias: ReadonlyMap<string, ModelProfessor>;
  classByKey: ReadonlyMap<string, ModelClass>;
}

/** How a solution row finds its class */
export function classKey(semester: number, discipline: string, number: number): string {
  return `${semester}|${discipline}|${number}`;
}

/** The instance from /edit/context, indexed and with what the screens derive from it */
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
