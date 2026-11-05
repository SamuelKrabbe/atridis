import type { EditModel, ModelProfessor } from '@/utils/edit/model';
import { fmt, roundHalfEven } from '@/utils/edit/format';

/**
 * Where every figure the screens compare is rounded to, and the one place that
 * says so: the weight mean as the solver floors it, and how a figure reads
 * when shown.
 */
export const ROUNDING = {
  /** W_p and its mean over the optimized professors, N_p's mean */
  decimals: 2,
  /** The largest N_p, an integer */
  integerDecimals: 0,
  /** The solver's W_p: mean of held weights, floored to `1/scale`, as an integer count of them */
  weightScaled: (sum: number, count: number, scale: number): number =>
    Math.floor((scale * sum) / count),
  /** A figure as it reads when shown, so a delta is the gap between what is shown */
  shown: roundHalfEven,
} as const;

/** True when two figures read differently once shown with `digits` decimals */
export function differs(a: number | null, b: number | null, digits: number): boolean {
  return fmt(a, digits) !== fmt(b, digits);
}

/** The hard rules the editor checks; its moves keep R1 and R2 by construction */
export type ProblemCode = 'R3' | 'R4' | 'R5' | 'R6' | 'R7';

/** One rule a professor's classes break */
export interface Problem {
  code: ProblemCode;
  /** Identifies the same breach before and after a move, so only new ones show */
  key: string;
  /** pt-BR, naming the numbers */
  text: string;
}

/** What a professor's classes add up to */
export interface ProfStats {
  /** Classes held, by `ModelClass.id` */
  ids: number[];
  /** Hours by semester number */
  load: Record<number, number>;
  total: number;
  /** Gap between the semesters, in hours */
  delta: number;
  problems: Problem[];
  /** Holds at least one PDS class */
  pds: boolean;
  /** W_p scaled to an integer, as the solver holds it; null without a W_p */
  wScaled: number | null;
  /** W_p: null for a professor with no W_p, and while no class is held */
  W: number | null;
  /** N_p: distinct non-PDS disciplines among classes that were not preassigned; 0 when inactive all year */
  N: number;
  /** Distinct non-PDS disciplines held only through a preassigned class */
  pre: number;
}

/**
 * One professor's loads, W_p, N_p and R3–R7 breaches when holding `ids`.
 *
 * The twin of the Reporter and of `reference()` in
 * api/tests/test_edit_formulas.py: change all three together.
 */
export function profStats(model: EditModel, p: ModelProfessor, ids: number[]): ProfStats {
  const load: Record<number, number> = {};
  const pdsBySemester: Record<number, number> = {};
  for (const semester of model.semesters) {
    load[semester] = 0;
    pdsBySemester[semester] = 0;
  }
  const free = new Set<string>();
  const preassigned = new Set<string>();
  const repetition = new Map<string, number>();
  let weightSum = 0;
  let pds = false;

  for (const id of ids) {
    const c = model.classes[id];
    load[c.semester] += c.hours;
    weightSum += c.weights[p.alias] ?? 0;
    if (c.pds) {
      pds = true;
      pdsBySemester[c.semester]++;
      continue;
    }
    repetition.set(c.discipline, (repetition.get(c.discipline) ?? 0) + 1);
    (c.preassigned ? preassigned : free).add(c.discipline);
  }

  const [first, second] = model.semesters;
  const total = model.semesters.reduce((sum, semester) => sum + load[semester], 0);
  const delta = Math.abs(load[first] - load[second]);

  const problems: Problem[] = [];
  if (total < p.annualMin) {
    problems.push({
      code: 'R3', key: 'R3', text: `abaixo do mínimo: ${total} de ${p.annualMin} h`,
    });
  }
  if (total - p.annualMin > p.max_overload) {
    problems.push({
      code: 'R4', key: 'R4', text: `acima do máximo: ${total} de ${p.maxLoad} h`,
    });
  }
  if (p.active[0] && p.active[1] && delta > p.max_imbalance) {
    problems.push({
      code: 'R5',
      key: 'R5',
      text: `S1 com ${load[first]} h e S2 com ${load[second]} h: diferença de ${delta} h, `
        + `máximo ${p.max_imbalance}`,
    });
  }
  for (const semester of model.semesters) {
    if (pdsBySemester[semester] > model.maxPds) {
      problems.push({
        code: 'R6',
        key: `R6-${semester}`,
        text: `${pdsBySemester[semester]} turmas de PDS no S${semester}, máximo ${model.maxPds}`,
      });
    }
  }
  for (const [discipline, count] of repetition) {
    if (count > p.max_repetition) {
      problems.push({
        code: 'R7',
        key: `R7-${discipline}`,
        text: `${count} turmas de ${discipline}, máximo ${p.max_repetition}`,
      });
    }
  }

  const wScaled = p.guaranteed_class && ids.length
    ? ROUNDING.weightScaled(weightSum, ids.length, model.scale)
    : null;
  return {
    ids,
    load,
    total,
    delta,
    problems,
    pds,
    wScaled,
    W: wScaled === null ? null : wScaled / model.scale,
    N: p.active.some(Boolean) ? free.size : 0,
    pre: [...preassigned].filter(discipline => !free.has(discipline)).length,
  };
}

/** Classes held per professor under an assignment, in class order */
export function groupByProfessor(model: EditModel, assignment: string[]): Map<string, number[]> {
  const held = new Map<string, number[]>(model.professors.map(p => [p.alias, []]));
  assignment.forEach((alias, id) => held.get(alias)?.push(id));
  return held;
}

/** `ProfStats` by professor alias */
export type StatsByProfessor = ReadonlyMap<string, ProfStats>;

/**
 * Every professor's figures under an assignment. With `reuse`, a professor
 * whose classes did not change keeps that map's object, so memoized rows and
 * cards skip the re-render; on a slow machine re-rendering every row per
 * hovered move makes the editor lag.
 */
export function allStats(
  model: EditModel, assignment: string[], reuse?: StatsByProfessor,
): StatsByProfessor {
  const held = groupByProfessor(model, assignment);
  return new Map(model.professors.map(p => {
    const ids = held.get(p.alias) ?? [];
    const previous = reuse?.get(p.alias);
    const same = previous && previous.ids.length === ids.length
      && previous.ids.every((id, i) => id === ids[i]);
    return [p.alias, same ? previous : profStats(model, p, ids)];
  }));
}

/** The four global objectives, over the optimized professors */
export interface Objectives {
  /** Satisfação: mean W_p */
  wMean: number | null;
  /** Equilíbrio da satisfação: smallest W_p */
  wMin: number | null;
  /** Fragmentação: mean N_p */
  nMean: number | null;
  /** Fragmentação máxima: largest N_p */
  nMax: number | null;
}

/** One objective as every screen lists it */
export interface ObjectiveSpec {
  key: keyof Objectives;
  /** pt-BR name on screen */
  label: string;
  better: 'up' | 'down';
  digits: number;
}

/** The four objectives in stage order: the Nth entry is the solver's objective N */
export const OBJECTIVES: readonly ObjectiveSpec[] = [
  { key: 'wMean', label: 'Satisfação', better: 'up', digits: ROUNDING.decimals },
  { key: 'wMin', label: 'Equilíbrio da satisfação', better: 'up', digits: ROUNDING.decimals },
  { key: 'nMean', label: 'Fragmentação', better: 'down', digits: ROUNDING.decimals },
  { key: 'nMax', label: 'Fragmentação máxima', better: 'down', digits: ROUNDING.integerDecimals },
];

/**
 * The objectives as the solver defines them: the floored W_p are summed before
 * dividing. A professor in P_otm holding nothing, which only an edit can cause
 * (and R3 flags), counts as W_p = 0, so the damage shows in the figures.
 */
export function objectives(model: EditModel, stats: StatsByProfessor): Objectives {
  const scaled: number[] = [];
  const counts: number[] = [];
  for (const p of model.professors) {
    if (!p.inObjectives) continue;
    const s = stats.get(p.alias)!;
    scaled.push(s.wScaled ?? 0);
    counts.push(s.N);
  }
  if (!counts.length) return { wMean: null, wMin: null, nMean: null, nMax: null };
  const sum = (values: number[]): number => values.reduce((total, v) => total + v, 0);
  return {
    wMean: sum(scaled) / (model.scale * scaled.length),
    wMin: Math.min(...scaled) / model.scale,
    nMean: sum(counts) / counts.length,
    nMax: Math.max(...counts),
  };
}

/** N_p as the reports show it: "3", "3 + 1", "3 + PDS", "3 + 1 + PDS" */
export function nTerms(s: ProfStats): string {
  return [String(s.N), ...(s.pre ? [String(s.pre)] : []), ...(s.pds ? ['PDS'] : [])].join(' + ');
}

/** Breaches in `after` that `before` did not have */
export function newProblems(before: ProfStats, after: ProfStats): Problem[] {
  const known = new Set(before.problems.map(p => p.key));
  return after.problems.filter(p => !known.has(p.key));
}

/** How many rules are broken in all, across professors */
export function totalProblems(stats: StatsByProfessor): number {
  let total = 0;
  for (const s of stats.values()) total += s.problems.length;
  return total;
}

/**
 * The move of an objective from `reference` to `value`, as the gap between the
 * figures as shown. Null when they read the same, or either is missing.
 */
export function objectiveDelta(
  value: number | null, reference: number | null, digits: number, better: 'up' | 'down',
): { text: string; improved: boolean } | null {
  if (value === null || reference === null || !differs(value, reference, digits)) return null;
  const shown = ROUNDING.shown(value, digits);
  const shownReference = ROUNDING.shown(reference, digits);
  const up = shown > shownReference;
  return {
    text: `${up ? '+' : '−'}${fmt(Math.abs(shown - shownReference), digits)}`,
    improved: better === 'up' ? up : !up,
  };
}

/** True when the professor holds nothing now and has no semester to hold anything in */
export function idleAllYear(professor: ModelProfessor, stats: ProfStats): boolean {
  return !professor.active.some(Boolean) && !stats.ids.length;
}
