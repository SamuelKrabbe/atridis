import type { EditModel, ModelProfessor } from '@/utils/edit/model';
import { fmt, roundHalfEven } from '@/utils/edit/format';

/**
 * Único lugar que define o arredondamento dos valores que as telas comparam:
 * como o otimizador trunca W_p e como um valor aparece exibido.
 */
export const ROUNDING = {
  /** W_p, sua média sobre P_otm e a média de N_p */
  decimals: 2,
  /** O maior N_p, inteiro */
  integerDecimals: 0,
  /** W_p do otimizador: média dos pesos atribuídos truncada a `1/scale`, como inteiro */
  weightScaled: (sum: number, count: number, scale: number): number =>
    Math.floor((scale * sum) / count),
  /** Valor como exibido, para a variação ser a diferença entre o que se vê */
  shown: roundHalfEven,
} as const;

/** `true` se os valores diferem ao serem exibidos com `digits` casas decimais */
export function differs(a: number | null, b: number | null, digits: number): boolean {
  return fmt(a, digits) !== fmt(b, digits);
}

/** Regras rígidas que o editor verifica; suas mudanças mantêm R1 e R2 por construção */
export type ProblemCode = 'R3' | 'R4' | 'R5' | 'R6' | 'R7';

/** Uma regra que as turmas de um professor violam */
export interface Problem {
  code: ProblemCode;
  /** Identifica a violação antes e depois de uma mudança, para só as novas aparecerem */
  key: string;
  /** pt-BR, nomeando os números */
  text: string;
}

/** O resumo das turmas atribuídas a um professor */
export interface ProfStats {
  /** Turmas atribuídas, por `ModelClass.id` */
  ids: number[];
  /** Horas por número de semestre */
  load: Record<number, number>;
  total: number;
  /** Δ_p: diferença entre os semestres, em horas */
  delta: number;
  problems: Problem[];
  /** `true` se tem ao menos uma turma PDS */
  pds: boolean;
  /** W_p escalado a inteiro, como o otimizador o guarda; null sem W_p */
  wScaled: number | null;
  /** W_p; null para professor sem W_p ou sem turma */
  W: number | null;
  /** N_p: disciplinas não PDS diferentes nas turmas não pré-atribuídas; 0 se inativo o ano todo */
  N: number;
  /** pre_p: disciplinas não PDS diferentes alcançadas só por turma pré-atribuída */
  pre: number;
}

/**
 * Cargas, W_p, N_p e violações R3–R7 de um professor com as turmas `ids`.
 *
 * Gêmea do Reporter e de `reference()` em api/tests/test_edit_formulas.py:
 * altere as três juntas.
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

/** Turmas atribuídas a cada professor, na ordem das turmas */
export function groupByProfessor(model: EditModel, assignment: string[]): Map<string, number[]> {
  const held = new Map<string, number[]>(model.professors.map(p => [p.alias, []]));
  assignment.forEach((alias, id) => held.get(alias)?.push(id));
  return held;
}

/** Indexado por alias */
export type StatsByProfessor = ReadonlyMap<string, ProfStats>;

/**
 * Os valores de todo professor numa atribuição. Com `reuse`, um professor cujas
 * turmas não mudaram mantém o objeto anterior, para linhas e cartões memoizados
 * não re-renderizarem: re-renderizar tudo a cada hover trava máquinas lentas.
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

/** Os quatro objetivos, sobre os professores de P_otm */
export interface Objectives {
  /** Satisfação global: média de W_p */
  wMean: number | null;
  /** Equilíbrio da satisfação: menor W_p */
  wMin: number | null;
  /** Fragmentação global: média de N_p */
  nMean: number | null;
  /** Equilíbrio da fragmentação: maior N_p */
  nMax: number | null;
}

/** Um objetivo como as telas o listam */
export interface ObjectiveSpec {
  key: keyof Objectives;
  /** Rótulo na tela */
  label: string;
  better: 'up' | 'down';
  digits: number;
}

/** Na ordem das etapas: a N-ésima entrada é o objetivo N do otimizador */
export const OBJECTIVES: readonly ObjectiveSpec[] = [
  { key: 'wMean', label: 'Satisfação global', better: 'up', digits: ROUNDING.decimals },
  { key: 'wMin', label: 'Equilíbrio da satisfação', better: 'up', digits: ROUNDING.decimals },
  { key: 'nMean', label: 'Fragmentação global', better: 'down', digits: ROUNDING.decimals },
  { key: 'nMax', label: 'Equilíbrio da fragmentação', better: 'down', digits: ROUNDING.integerDecimals },
];

/**
 * Os objetivos como o otimizador os define: soma os W_p já truncados antes de
 * dividir. Um professor de P_otm sem turmas, que só uma edição produz (e R3
 * acusa), conta como W_p = 0, para o dano aparecer nos valores.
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

/** N_p como os relatórios o exibem: "3", "3 + 1", "3 + PDS", "3 + 1 + PDS" */
export function nTerms(s: ProfStats): string {
  return [String(s.N), ...(s.pre ? [String(s.pre)] : []), ...(s.pds ? ['PDS'] : [])].join(' + ');
}

/** Violações em `after` que `before` não tinha */
export function newProblems(before: ProfStats, after: ProfStats): Problem[] {
  const known = new Set(before.problems.map(p => p.key));
  return after.problems.filter(p => !known.has(p.key));
}

/** Total de regras violadas, somando os professores */
export function totalProblems(stats: StatsByProfessor): number {
  let total = 0;
  for (const s of stats.values()) total += s.problems.length;
  return total;
}

/**
 * Variação de um objetivo de `reference` para `value`, pela diferença entre os
 * valores exibidos. Null se ambos aparecem iguais ou algum falta.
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

/** `true` se o professor não tem turma agora nem semestre ativo */
export function idleAllYear(professor: ModelProfessor, stats: ProfStats): boolean {
  return !professor.active.some(Boolean) && !stats.ids.length;
}
