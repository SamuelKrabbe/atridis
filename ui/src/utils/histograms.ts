/** Agrupamento em bins dos quatro gráficos de distribuição dos professores */
import { formatDecimal, formatFixed } from '@/utils/numberFormat';

/** Linha de um professor em `professors_results`, com valores já convertidos */
export type ProfessorRow = Record<string, unknown>;

export interface Bin {
  /** Borda esquerda; a barra vai daqui até `end` e a marca do eixo fica sob ela */
  start: number;
  /** Borda direita; null em bin de valor exato */
  end: number | null;
  /** Professores no bin, por nome de série */
  counts: Record<string, number>;
  /** Dos de `counts`, os que têm termo PRE ou PDS */
  marked: Record<string, number>;
}

export interface MetricSpec {
  id: string;
  title: string;
  /** Legenda do eixo, com o símbolo da métrica */
  axisLabel: string;
  /**
   * Máximo da métrica; é um valor, não início de intervalo, e ganha bin
   * próprio. null para seguir os dados.
   */
  cap: number | null;
  /**
   * `true` se a métrica é uma média: a barra cobre [n, n+1) e o eixo é marcado
   * nas bordas. Uma contagem é marcada sob a barra.
   */
  continuous: boolean;
  /**
   * Soma pre_p e PDS_p a N_p, que exclui ambos, e divide cada barra entre os
   * professores sem nenhum dos dois e os com algum.
   */
  addsPreAndPds: boolean;
  caption: string;
}

// O peso para em 10, o teto de W_cp (Constants.WEIGHT_MAX). Os demais seguem os dados: um
// teto fixo cortaria um professor real do gráfico.
export const METRICS: MetricSpec[] = [
  {
    id: 'weight',
    title: 'Satisfação',
    axisLabel: 'Peso anual médio (W)',
    cap: 10,
    continuous: true,
    addsPreAndPds: false,
    caption: 'Número de professores em cada faixa de peso de satisfação.',
  },
  {
    id: 'disciplines',
    title: 'Fragmentação',
    axisLabel: 'Disciplinas diferentes (N + PRE + PDS)',
    cap: null,
    continuous: false,
    addsPreAndPds: true,
    caption: 'Número de professores que lecionam cada quantidade de disciplinas distintas, '
      + 'contando as pré-atribuídas e PDS.',
  },
  {
    id: 'load',
    title: 'Carga horária',
    axisLabel: 'Carga horária atribuída média',
    cap: null,
    continuous: false,
    addsPreAndPds: false,
    caption: 'Número de professores com cada carga horária média por semestre.',
  },
  {
    id: 'overload',
    title: 'Carga excedente',
    axisLabel: 'Carga horária excedente (TO)',
    cap: null,
    continuous: false,
    addsPreAndPds: false,
    caption: 'Número de professores que excedem sua carga horária anual, e em quanto.',
  },
];

// `single` é a coluna de professors_results; `compared` é o prefixo que /compare põe antes
// de "[solution name]" (evaluator.py).
export const METRIC_COLUMNS: Record<string, { single: string; compared: string }> = {
  weight: { single: 'Peso anual médio (W_p)', compared: 'Peso' },
  disciplines: { single: 'Disciplinas diferentes (N_p)', compared: 'Disciplinas' },
  load: { single: 'Carga horária atribuída — média', compared: 'Carga média' },
  overload: { single: 'Carga horária excedente (TO_p)', compared: 'Excedente' },
  // Sem gráfico próprio: somadas a `disciplines`, pois são o que N_p deixa de fora.
  preassigned: { single: 'Disciplinas pré-atribuídas (pre_p)', compared: 'Pré-atribuídas' },
  pds: { single: 'Leciona PDS (PDS_p)', compared: 'PDS' },
};

function toNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/** Uma série do gráfico: uma solução e seus valores */
export interface Series {
  name: string;
  values: number[];
  /** Valores dos professores com termo PRE ou PDS, também presentes em `values` */
  marked: number[];
}

/**
 * Conta cada série em bins inteiros comuns (8,5 cai no bin 8). Bins vazios
 * ficam: sem eles, uma lacuna nos dados viraria duas barras adjacentes.
 */
export function buildBins(series: Series[], cap: number | null): Bin[] {
  const all = series.flatMap(s => s.values);
  if (!all.length) return [];

  const binOf = (value: number): number => {
    const floored = Math.floor(value);
    return cap !== null && floored >= cap ? cap : floored;
  };

  const lowest = Math.min(...all.map(binOf));
  const highest = Math.max(...all.map(binOf));

  const bins: Bin[] = [];
  for (let start = lowest; start <= highest; start += 1) {
    bins.push({
      start,
      end: start === cap ? null : start + 1,
      counts: Object.fromEntries(series.map(s => [s.name, 0])),
      marked: Object.fromEntries(series.map(s => [s.name, 0])),
    });
  }

  for (const s of series) {
    for (const value of s.values) bins[binOf(value) - lowest].counts[s.name] += 1;
    for (const value of s.marked) bins[binOf(value) - lowest].marked[s.name] += 1;
  }
  return bins;
}

/**
 * Valores de uma métrica nas linhas de professores, sem os aliases excluídos.
 * Cada coluna de `addedColumns` é somada ao valor e marca o professor se
 * passar de 0; coluna ausente, de um resultado antigo, conta como 0.
 */
export function collectValues(
  rows: ProfessorRow[],
  column: string,
  aliasColumn: string,
  excludedAliases: ReadonlySet<string>,
  addedColumns: string[] = [],
): { values: number[]; marked: number[] } {
  const values: number[] = [];
  const marked: number[] = [];
  for (const row of rows) {
    if (excludedAliases.has(String(row[aliasColumn] ?? ''))) continue;
    const value = toNumber(row[column]);
    if (value === null) continue;
    const added = addedColumns.map(added => toNumber(row[added]) ?? 0);
    const total = added.reduce((sum, term) => sum + term, value);
    values.push(total);
    if (added.some(term => term > 0)) marked.push(total);
  }
  return { values, marked };
}

/**
 * Posicional, não o nome da solução: o Recharts lê um dataKey com pontos como
 * caminho aninhado, e com "run 1.2 final.csv" o gráfico ficaria vazio.
 */
export function seriesKey(index: number): string {
  return `s${index}`;
}

/** Parte da barra de uma série com os professores com termo PRE ou PDS */
export function markedKey(index: number): string {
  return `s${index}p`;
}

/**
 * Encurta o nome de uma solução para `maxChars` cortando o meio: as soluções de
 * uma execução só diferem no timestamp final.
 */
export function shortenSeriesName(name: string, maxChars: number): string {
  if (name.length <= maxChars) return name;
  const kept = maxChars - 1;
  const head = Math.ceil(kept / 2);
  return `${name.slice(0, head)}…${name.slice(head - kept)}`;
}

/**
 * Rótulo do bin na dica; intervalo se a métrica é contínua. Termina em 0,99,
 * não em 1: os valores têm duas casas e a borda direita é do bin seguinte.
 */
function binRange(bin: Bin, continuous: boolean): string {
  if (!continuous || bin.end === null) return formatDecimal(bin.start);
  return `${formatDecimal(bin.start)} – ${formatFixed(bin.end - 0.01, 2)}`;
}

/**
 * Borda direita do último bin, que não tem marca própria por nenhuma barra
 * começar nela. null para métrica discreta ou bin de valor exato.
 */
export function lastEdge(bins: Bin[], continuous: boolean): string | null {
  const last = bins[bins.length - 1];
  if (!continuous || !last || last.end === null) return null;
  return formatDecimal(last.end);
}

/**
 * Linhas do Recharts: uma por bin, duas chaves por série. `seriesKey` conta os
 * professores sem termo PRE nem PDS e `markedKey` os demais; empilhadas, dão o
 * total do bin.
 */
export function toChartRows(
  bins: Bin[],
  seriesNames: string[],
  continuous: boolean,
): Record<string, string | number>[] {
  return bins.map(bin => {
    const row: Record<string, string | number> = {
      bin: formatDecimal(bin.start),
      range: binRange(bin, continuous),
    };
    seriesNames.forEach((name, idx) => {
      const marked = bin.marked[name] ?? 0;
      row[seriesKey(idx)] = (bin.counts[name] ?? 0) - marked;
      row[markedKey(idx)] = marked;
    });
    return row;
  });
}
