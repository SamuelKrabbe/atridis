/**
 * Binning for the four professor-distribution charts.
 *
 * Every chart counts professors on the y axis and buckets one per-professor
 * metric on the x axis, so one binning routine serves all of them.
 */

/** A professor's row of a `professors_results` report, values already parsed. */
export type ProfessorRow = Record<string, unknown>;

export interface Bin {
  /** Axis tick, e.g. "3" or "10+". */
  label: string;
  /** Lower edge, used only for ordering. */
  start: number;
  /** Professors falling in this bin, per series name. */
  counts: Record<string, number>;
}

export interface MetricSpec {
  id: string;
  title: string;
  /** Axis caption, the metric's own symbol included. */
  axisLabel: string;
  /** Highest bin edge, or null to follow the data. */
  cap: number | null;
  /** Short sentence under the title explaining what one bar means. */
  caption: string;
}

/**
 * The four distributions, in the order they are laid out.
 *
 * Weight stops at 10 because W_cp is capped there (Constants.WEIGHT_MAX); the
 * rest follow whatever the instance produced, since teaching loads differ per
 * course and a hard cap would silently clip a real professor off the chart.
 */
export const METRICS: MetricSpec[] = [
  {
    id: 'weight',
    title: 'Satisfaction',
    axisLabel: 'Weight (W)',
    cap: 10,
    caption: 'How many professors ended up at each satisfaction weight.',
  },
  {
    id: 'disciplines',
    title: 'Fragmentation',
    axisLabel: 'Different disciplines (N)',
    cap: null,
    caption: 'How many professors teach each number of distinct disciplines.',
  },
  {
    id: 'load',
    title: 'Teaching load',
    axisLabel: 'Assigned average teaching load',
    cap: null,
    caption: 'How many professors carry each average per-semester load.',
  },
  {
    id: 'overload',
    title: 'Overload',
    axisLabel: 'Teaching overload (TO)',
    cap: null,
    caption: 'How many professors exceed their annual load, and by how much.',
  },
];

/**
 * Column each metric reads, per report shape.
 *
 * `single` names the column in a `professors_results` report; `compared` is the
 * prefix the comparison endpoint puts before "[solution name]" (evaluator.py).
 */
export const METRIC_COLUMNS: Record<string, { single: string; compared: string }> = {
  weight: { single: 'Weight (W_p)', compared: 'Weight' },
  disciplines: { single: 'Different disciplines (N_p)', compared: 'Disciplines' },
  load: { single: 'Assigned Average Teaching Load', compared: 'Avg Load' },
  overload: { single: 'Teaching Overload (TO_p)', compared: 'Overload' },
};

/**
 * Alias prefixes of professors who are not permanent staff.
 *
 * A convention of the professors sheet rather than a field of it: the
 * coordination names substitutes SUBST1..n, volunteers VOLUNT1..n and external
 * lecturers EXTERNO1..n. An alias that breaks the convention is counted as
 * permanent, which is why the filter is a checkbox and not a silent default.
 */
export const TEMPORARY_PREFIXES = ['SUBST', 'VOLUNT', 'EXTERN'] as const;

export function isTemporaryProfessor(alias: string): boolean {
  const upper = alias.trim().toUpperCase();
  return TEMPORARY_PREFIXES.some(prefix => upper.startsWith(prefix));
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
 * Counts each series into shared integer bins.
 *
 * Bins are whole numbers — a value lands in the bin it floors to, so an average
 * load of 8.5 counts as 8. Every bin between the lowest and highest is emitted
 * even when empty, otherwise a gap in the data would read as adjacent bars.
 *
 * @param series One entry per solution being charted.
 * @param cap Values at or above this fold into a final "cap+" bin.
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
  // Only say "10+" when something actually folded into that bin; a cap the data
  // never reaches would otherwise promise a range the chart does not hold
  const folded = cap !== null && all.some(value => Math.floor(value) > cap);

  const bins: Bin[] = [];
  for (let start = lowest; start <= highest; start += 1) {
    const capped = folded && start === cap;
    bins.push({
      label: capped ? `${start}+` : String(start),
      start,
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

/**
 * Pulls one metric's values out of professor rows.
 *
 * @param rows Professor rows of a report.
 * @param column Column holding the metric.
 * @param aliasColumn Column holding the professor alias.
 * @param excludeTemporary Drops substitutes, volunteers and external lecturers.
 */
export function collectValues(
  rows: ProfessorRow[],
  column: string,
  aliasColumn: string,
  excludeTemporary: boolean,
): number[] {
  const values: number[] = [];
  for (const row of rows) {
    if (excludeTemporary && isTemporaryProfessor(String(row[aliasColumn] ?? ''))) continue;
    const value = toNumber(row[column]);
    if (value !== null) values.push(value);
  }
  return values;
}

/**
 * The key a series is stored under in the chart rows.
 *
 * Positional rather than the solution's own name: Recharts resolves a dotted
 * `dataKey` as a nested path, and a solution name keeps whatever the uploaded
 * file was called minus its last extension ("run 1.2 final.csv" survives as
 * "run 1.2 final"), which would silently read as an empty series.
 */
export function seriesKey(index: number): string {
  return `s${index}`;
}

/** Rows Recharts reads: one per bin, one key per series. */
export function toChartRows(
  bins: Bin[],
  seriesNames: string[],
): Record<string, string | number>[] {
  return bins.map(bin => {
    const row: Record<string, string | number> = { bin: bin.label };
    seriesNames.forEach((name, idx) => { row[seriesKey(idx)] = bin.counts[name] ?? 0; });
    return row;
  });
}
