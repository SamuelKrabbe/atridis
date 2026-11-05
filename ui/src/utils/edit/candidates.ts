import type { EditModel } from '@/utils/edit/model';
import {
  newProblems, profStats, type Problem, type ProfStats, type StatsByProfessor,
} from '@/utils/edit/stats';

/** A professor a class could pass to, with what the move would do to them */
export interface Candidate {
  alias: string;
  /** W_cp of the class for this professor */
  weight: number;
  before: ProfStats;
  after: ProfStats;
  /** Breaches the move would create, not ones the professor already had */
  fresh: Problem[];
  /** Change in N_p; breaks ties between equal weights, fewer new disciplines first */
  nChange: number;
}

/**
 * Everyone who could take class `cls` from its current holder, best first:
 * heaviest weight, then least added fragmentation. Callers split the list on
 * `fresh` to separate the clean moves from the ones with a warning.
 */
export function candidatesFor(
  model: EditModel, assignment: string[], stats: StatsByProfessor, cls: number,
): Candidate[] {
  const c = model.classes[cls];
  const holder = assignment[cls];
  return Object.entries(c.weights)
    .filter(([alias]) => alias !== holder && model.professorByAlias.has(alias))
    .map(([alias, weight]): Candidate => {
      const before = stats.get(alias)!;
      const after = profStats(model, model.professorByAlias.get(alias)!, [...before.ids, cls]);
      return {
        alias, weight, before, after, fresh: newProblems(before, after), nChange: after.N - before.N,
      };
    })
    .sort((a, b) => b.weight - a.weight || a.nChange - b.nChange);
}

/** What the holder of a class is left with once it is taken from them */
export interface GiverOutcome {
  alias: string;
  before: ProfStats;
  after: ProfStats;
  fresh: Problem[];
}

/** What taking `cls` leaves its current holder with, and the breaches it opens */
export function giverOutcome(
  model: EditModel, assignment: string[], stats: StatsByProfessor, cls: number,
): GiverOutcome {
  const alias = assignment[cls];
  const before = stats.get(alias)!;
  const after = profStats(
    model, model.professorByAlias.get(alias)!, before.ids.filter(id => id !== cls),
  );
  return { alias, before, after, fresh: newProblems(before, after) };
}

/** A breach a taking move creates, and whose it is */
export interface TakeProblem extends Problem {
  who: string;
}

/** A class the professor could take over, with the effect on both ends of the move */
export interface TakeItem {
  cls: number;
  holder: string;
  weight: number;
  /** The professor after taking it */
  taker: ProfStats;
  fresh: TakeProblem[];
}

/**
 * Every free class `alias` has a weight for and does not hold, the ones that
 * break nothing first, then by weight.
 */
export function takeItems(
  model: EditModel, assignment: string[], stats: StatsByProfessor, alias: string,
): TakeItem[] {
  const taker = model.professorByAlias.get(alias)!;
  const before = stats.get(alias)!;
  return model.classes
    .filter(c => c.weights[alias] && assignment[c.id] !== alias && !c.preassigned)
    .map((c): TakeItem => {
      const holder = assignment[c.id];
      const giverBefore = stats.get(holder)!;
      const takerAfter = profStats(model, taker, [...before.ids, c.id]);
      const giverAfter = profStats(
        model, model.professorByAlias.get(holder)!, giverBefore.ids.filter(id => id !== c.id),
      );
      return {
        cls: c.id,
        holder,
        weight: c.weights[alias],
        taker: takerAfter,
        fresh: [
          ...newProblems(before, takerAfter).map(p => ({ ...p, who: alias })),
          ...newProblems(giverBefore, giverAfter).map(p => ({ ...p, who: holder })),
        ],
      };
    })
    .sort((a, b) => a.fresh.length - b.fresh.length || b.weight - a.weight);
}
