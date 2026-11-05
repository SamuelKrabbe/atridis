import type { EditModel } from '@/utils/edit/model';
import {
  newProblems, profStats, type Problem, type ProfStats, type StatsByProfessor,
} from '@/utils/edit/stats';

/** Um professor que poderia receber a turma, com o efeito da mudança sobre ele */
export interface Candidate {
  alias: string;
  /** W_cp da turma para este professor */
  weight: number;
  before: ProfStats;
  after: ProfStats;
  /** Violações que a mudança criaria, sem as que o professor já tinha */
  fresh: Problem[];
  /** Variação de N_p; desempata pesos iguais, menor primeiro */
  nChange: number;
}

/**
 * Quem poderia receber a turma `cls`, do melhor ao pior: maior peso, depois
 * menor aumento de N_p. Quem chama separa por `fresh` as mudanças limpas das
 * que geram alerta.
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

/** O efeito sobre o professor que perde a turma */
export interface GiverOutcome {
  alias: string;
  before: ProfStats;
  after: ProfStats;
  fresh: Problem[];
}

/** O efeito de tirar `cls` do professor atual, com as violações que surgem */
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

/** Violação criada ao tomar uma turma, com o professor afetado */
export interface TakeProblem extends Problem {
  who: string;
}

/** Uma turma que o professor poderia tomar, com o efeito nos dois professores */
export interface TakeItem {
  cls: number;
  holder: string;
  weight: number;
  /** O professor depois de assumi-la */
  taker: ProfStats;
  fresh: TakeProblem[];
}

/**
 * Toda turma não pré-atribuída em que `alias` tem peso e que não é dele:
 * primeiro as que não violam nada, depois por peso.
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
