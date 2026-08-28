/** Binning for the four professor-distribution charts. */

/** A professor's row of a `professors_results` report, values already parsed. */
export type ProfessorRow = Record<string, unknown>;

// Temporary: the line is on trial because it keeps fractional values visible
// instead of flooring them into a bin. Drop the loser and this type with it.
export type ChartVariant = 'bar' | 'line';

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

// `single` is the professors_results column; `compared` is what /compare puts
// before "[solution name]" (evaluator.py)
export const METRIC_COLUMNS: Record<string, { single: string; compared: string }> = {
  weight: { single: 'Weight (W_p)', compared: 'Weight' },
  disciplines: { single: 'Different disciplines (N_p)', compared: 'Disciplines' },
  load: { single: 'Assigned Average Teaching Load', compared: 'Avg Load' },
  overload: { single: 'Teaching Overload (TO_p)', compared: 'Overload' },
};

// A naming convention of the professors sheet, not a field of it, so an alias
// breaking it counts as permanent. Hence a checkbox rather than a silent filter.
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
 * Counts each series into shared whole-number bins, so 8.5 lands in bin 8.
 *
 * Empty bins are kept: dropping one would draw a gap in the data as two
 * adjacent bars. Values at or above `cap` fold into a final "cap+" bin.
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
  // Only say "10+" if something really folded in; a cap the data never reaches
  // would promise a range the chart does not hold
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

/** Pulls one metric's values out of professor rows. */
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

// Positional, not the solution's name: Recharts reads a dotted dataKey as a
// nested path, and "run 1.2 final.csv" keeps its dots. It would chart as empty.
export function seriesKey(index: number): string {
  return `s${index}`;
}

/**
 * Rows for the line variant: one per distinct value, counted exactly.
 *
 * Unlike the bins, 8.5 keeps its own place. A series with nobody at a value
 * gets 0 rather than a gap, which would read as missing data instead of none.
 */
export function toLineRows(series: Series[]): Record<string, number>[] {
  const counted = series.map(s => {
    const counts = new Map<number, number>();
    for (const value of s.values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
  });

  const values = new Set<number>();
  for (const counts of counted) for (const value of counts.keys()) values.add(value);

  return [...values].sort((a, b) => a - b).map(x => {
    const row: Record<string, number> = { x };
    counted.forEach((counts, idx) => { row[seriesKey(idx)] = counts.get(x) ?? 0; });
    return row;
  });
}

/** Whole-number ticks spanning the values, so a 7.5 point sits between two. */
export function integerTicks(rows: Record<string, number>[]): number[] {
  if (!rows.length) return [];
  const lowest = Math.floor(rows[0].x);
  const highest = Math.ceil(rows[rows.length - 1].x);

  const ticks: number[] = [];
  for (let tick = lowest; tick <= highest; tick += 1) ticks.push(tick);
  return ticks;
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
