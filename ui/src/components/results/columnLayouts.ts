import type { ResultColumn } from '@/components/results/ReportTable';

// API column names are too long for a readable table. Keys must match SolutionReporter's
// output (api/src/model/reporter.py).
const PROFESSORS_RESULTS: ResultColumn[] = [
  { key: 'Professor', label: 'Professor' },
  { key: 'Min Semester 1 Teaching Load', group: 'Min Teaching Load (STL_min)', label: 'S1' },
  { key: 'Min Semester 2 Teaching Load', group: 'Min Teaching Load (STL_min)', label: 'S2' },
  { key: 'Average Teaching Load', group: 'Min Teaching Load (STL_min)', label: 'Avg' },
  { key: 'Max Annual Teaching Overload', group: 'Max Annual Teaching Overload', label: '(TO_max)' },
  { key: 'Max Imbalance', group: 'Max Imbalance', label: '(Δ_max)' },
  { key: 'Assigned Semester 1 Teaching Load (STL_p1)', group: 'Assigned Teaching Load (STL)', label: 'S1' },
  { key: 'Assigned Semester 2 Teaching Load (STL_p2)', group: 'Assigned Teaching Load (STL)', label: 'S2' },
  { key: 'Assigned Average Teaching Load', group: 'Assigned Teaching Load (STL)', label: 'Avg' },
  { key: 'Teaching Overload (TO_p)', group: 'Teaching Overload', label: '(TO)' },
  { key: 'Imbalance (∆_p)', group: 'Imbalance', label: '(Δ)' },
  { key: 'Different disciplines (N_p)', group: 'Different disciplines', label: '(N)' },
  { key: 'Weight (W_p)', group: 'Weight', label: '(W)' },
];

/** Columns the charts read but a reader has no use for, so no table shows them */
export const HIDDEN_COLUMNS: ReadonlySet<string> = new Set(['Category']);

const LAYOUTS: Record<string, ResultColumn[]> = {
  professors_results: PROFESSORS_RESULTS,
};

/**
 * Grouped layout for a report, or a flat column per key. A layout naming columns the
 * payload lacks is dropped, so an API rename degrades to the flat table.
 */
export function resolveColumns(reportKey: string, keys: string[]): ResultColumn[] {
  keys = keys.filter(key => !HIDDEN_COLUMNS.has(key));
  const layout = LAYOUTS[reportKey];
  if (!layout) return keys.map(key => ({ key, label: key }));

  const present = new Set(keys);
  if (!layout.every(c => present.has(c.key))) return keys.map(key => ({ key, label: key }));

  const laidOut = new Set(layout.map(c => c.key));
  const extra = keys.filter(key => !laidOut.has(key)).map(key => ({ key, label: key }));
  return [...layout, ...extra];
}
