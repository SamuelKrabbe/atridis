/** Binning for the four professor-distribution charts */
import { formatDecimal, formatFixed } from '@/utils/numberFormat';

/** A professor's row of a `professors_results` report, values already parsed */
export type ProfessorRow = Record<string, unknown>;

export interface Bin {
  /** Left edge. The bar spans from here to `end`, and the tick sits under it. */
  start: number;
  /** Right edge, or null on a bin holding one exact value rather than a range */
  end: number | null;
  /** Professors falling in this bin, per series name */
  counts: Record<string, number>;
  /** Of `counts`, the professors with a PRE or PDS term */
  marked: Record<string, number>;
}

export interface MetricSpec {
  id: string;
  title: string;
  /** Axis caption, the metric's own symbol included */
  axisLabel: string;
  /**
   * The metric's maximum. It is a value in its own right, not the start of a
   * range, so it gets a bin of its own. Null to follow the data.
   */
  cap: number | null;
  /**
   * True when the metric averages out to values between whole numbers, so a
   * bar stands for the interval [n, n+1) and the axis is ticked at the edges.
   * A plain count is ticked under its bar instead.
   */
  continuous: boolean;
  /**
   * Adds the PRE and PDS terms to N, which leaves both out, and splits every
   * bar into the professors with neither and those with either.
   */
  addsPreAndPds: boolean;
  caption: string;
}

// Weight stops at 10 because W_cp does (Constants.WEIGHT_MAX). The rest follow
// the data: a fixed cap would clip a real professor off the chart.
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
      + 'contando as pré-atribuídas e PDS. O topo de cada barra são os professores com '
      + 'PRE ou PDS.',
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

// `single` is the professors_results column; `compared` is what /compare puts
// before "[solution name]" (evaluator.py).
export const METRIC_COLUMNS: Record<string, { single: string; compared: string }> = {
  weight: { single: 'Peso anual médio (W_p)', compared: 'Peso' },
  disciplines: { single: 'Disciplinas diferentes (N_p)', compared: 'Disciplinas' },
  load: { single: 'Carga horária atribuída — média', compared: 'Carga média' },
  overload: { single: 'Carga horária excedente (TO_p)', compared: 'Excedente' },
  // Read beside `disciplines` rather than charted on their own: what N_p leaves
  // out, the non-PDS disciplines held only by preassignment and PDS as 0 or 1.
  preassigned: { single: 'Disciplinas pré-atribuídas (pre_p)', compared: 'Pré-atribuídas' },
  pds: { single: 'Leciona PDS (PDS_p)', compared: 'PDS' },
};

function toNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/** One named distribution to draw: a solution and the values it produced */
export interface Series {
  name: string;
  values: number[];
  /** The values of the professors with a PRE or PDS term, also in `values` */
  marked: number[];
}

/**
 * Counts each series into shared whole-number bins, so 8.5 lands in bin 8.
 *
 * Empty bins are kept: dropping one would draw a gap in the data as two
 * adjacent bars. `cap` is the top of the scale rather than a range, so it
 * takes a bin holding only itself.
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
 * Pulls one metric's values out of professor rows, skipping the excluded aliases.
 *
 * Each of `addedColumns` is added to the value, and the professors with any
 * of them above 0 are also marked. A result stored before the API reported
 * them lacks the columns, and reads as 0.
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

// Positional, not the solution's name: Recharts reads a dotted dataKey as a
// nested path, and "run 1.2 final.csv" keeps its dots. It would chart as empty.
export function seriesKey(index: number): string {
  return `s${index}`;
}

/** The part of a series' bar standing for professors with a PRE or PDS term */
export function markedKey(index: number): string {
  return `s${index}p`;
}

/**
 * Fits a solution's name into a legend entry of at most `maxChars`.
 *
 * The middle goes, not the end: solutions of one run share a prefix and differ
 * only in the timestamp that closes them, so cutting the tail would leave four
 * entries reading the same.
 */
export function shortenSeriesName(name: string, maxChars: number): string {
  if (name.length <= maxChars) return name;
  const kept = maxChars - 1;
  const head = Math.ceil(kept / 2);
  return `${name.slice(0, head)}…${name.slice(head - kept)}`;
}

/**
 * What the tooltip calls a bin: an interval when the metric is continuous
 *
 * The interval stops short of its own right edge, which belongs to the next
 * bin. Reported values carry two decimals, so 0.99 is the largest one in
 * [0, 1).
 */
function binRange(bin: Bin, continuous: boolean): string {
  if (!continuous || bin.end === null) return formatDecimal(bin.start);
  return `${formatDecimal(bin.start)} – ${formatFixed(bin.end - 0.01, 2)}`;
}

/**
 * Right edge of the last bin, which no bar starts at and so gets no tick of
 * its own. Null when there is none to name: a discrete metric ticks under its
 * bars, and a bin holding one exact value has no right edge.
 */
export function lastEdge(bins: Bin[], continuous: boolean): string | null {
  const last = bins[bins.length - 1];
  if (!continuous || !last || last.end === null) return null;
  return formatDecimal(last.end);
}

/**
 * Rows Recharts reads: one per bin, two keys per series. `seriesKey` holds the
 * professors with neither a PRE nor a PDS term and `markedKey` the rest, so
 * the two stack into the bin's total.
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
