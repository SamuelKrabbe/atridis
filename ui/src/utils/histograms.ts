/** Binning for the four professor-distribution charts. */

/** A professor's row of a `professors_results` report, values already parsed. */
export type ProfessorRow = Record<string, unknown>;

export interface Bin {
  /** Left edge. The bar spans from here to `end`, and the tick sits under it. */
  start: number;
  /** Right edge, or null on a bin holding one exact value rather than a range. */
  end: number | null;
  /** Professors falling in this bin, per series name. */
  counts: Record<string, number>;
}

export interface MetricSpec {
  id: string;
  title: string;
  /** Axis caption, the metric's own symbol included. */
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
  caption: string;
}

// Weight stops at 10 because W_cp does (Constants.WEIGHT_MAX). The rest follow
// the data: a fixed cap would clip a real professor off the chart.
export const METRICS: MetricSpec[] = [
  {
    id: 'weight',
    title: 'Satisfaction',
    axisLabel: 'Weight (W)',
    cap: 10,
    continuous: true,
    caption: 'How many professors fall in each satisfaction weight range.',
  },
  {
    id: 'disciplines',
    title: 'Fragmentation',
    axisLabel: 'Different disciplines (N)',
    cap: null,
    continuous: false,
    caption: 'How many professors teach each number of distinct disciplines.',
  },
  {
    id: 'load',
    title: 'Teaching load',
    axisLabel: 'Assigned average teaching load',
    cap: null,
    continuous: false,
    caption: 'How many professors carry each average per-semester load.',
  },
  {
    id: 'overload',
    title: 'Overload',
    axisLabel: 'Teaching overload (TO)',
    cap: null,
    continuous: false,
    caption: 'How many professors exceed their annual load, and by how much.',
  },
];

// `single` is the professors_results column; `compared` is what /compare puts
// before "[solution name]" (evaluator.py).
export const METRIC_COLUMNS: Record<string, { single: string; compared: string }> = {
  weight: { single: 'Weight (W_p)', compared: 'Weight' },
  disciplines: { single: 'Different disciplines (N_p)', compared: 'Disciplines' },
  load: { single: 'Assigned Average Teaching Load', compared: 'Avg Load' },
  overload: { single: 'Teaching Overload (TO_p)', compared: 'Overload' },
};

// A naming convention of the professors sheet, not a field of it, so an alias
// breaking it counts as permanent. Hence a checkbox rather than a silent filter.
// Same markers, matched the same way (anywhere in the alias), as
// TCCModel.EXCLUDED_PROF_TYPES: a chart that filtered differently would
// disagree with the fairness objectives it is drawn from.
export const EXCLUDED_PROF_TYPES = ['SUBST', 'VOLUNT', 'EXTERNO'] as const;

export function isExcludedProfessor(alias: string): boolean {
  const upper = alias.trim().toUpperCase();
  return EXCLUDED_PROF_TYPES.some(marker => upper.includes(marker));
}

function toNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/** One named distribution to draw: a solution and the values it produced. */
export interface Series {
  name: string;
  values: number[];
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
    });
  }

  for (const s of series) {
    for (const value of s.values) {
      const bin = bins[binOf(value) - lowest];
      bin.counts[s.name] += 1;
    }
  }
  return bins;
}

/** Pulls one metric's values out of professor rows. */
export function collectValues(
  rows: ProfessorRow[],
  column: string,
  aliasColumn: string,
  excludeProfTypes: boolean,
): number[] {
  const values: number[] = [];
  for (const row of rows) {
    if (excludeProfTypes && isExcludedProfessor(String(row[aliasColumn] ?? ''))) continue;
    const value = toNumber(row[column]);
    if (value !== null) values.push(value);
  }
  return values;
}

// Positional, not the solution's name: Recharts reads a dotted dataKey as a
// nested path, and "run 1.2 final.csv" keeps its dots. It would chart as empty.
export function seriesKey(index: number): string {
  return `s${index}`;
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
 * What the tooltip calls a bin: an interval when the metric is continuous.
 *
 * The interval stops short of its own right edge, which belongs to the next
 * bin. Reported values carry two decimals, so 0.99 is the largest one in
 * [0, 1).
 */
function binRange(bin: Bin, continuous: boolean): string {
  if (!continuous || bin.end === null) return String(bin.start);
  return `${bin.start} – ${(bin.end - 0.01).toFixed(2)}`;
}

/**
 * Right edge of the last bin, which no bar starts at and so gets no tick of
 * its own. Null when there is none to name: a discrete metric ticks under its
 * bars, and a bin holding one exact value has no right edge.
 */
export function lastEdge(bins: Bin[], continuous: boolean): string | null {
  const last = bins[bins.length - 1];
  if (!continuous || !last || last.end === null) return null;
  return String(last.end);
}

/** Rows Recharts reads: one per bin, one key per series. */
export function toChartRows(
  bins: Bin[],
  seriesNames: string[],
  continuous: boolean,
): Record<string, string | number>[] {
  return bins.map(bin => {
    const row: Record<string, string | number> = {
      bin: String(bin.start),
      range: binRange(bin, continuous),
    };
    seriesNames.forEach((name, idx) => { row[seriesKey(idx)] = bin.counts[name] ?? 0; });
    return row;
  });
}
