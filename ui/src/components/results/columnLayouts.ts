import type { ResultColumn } from '@/components/results/ReportTable';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { formatCell } from '@/utils/numberFormat';

// API column names are too long for a readable table. Keys must match SolutionReporter's
// output (api/src/model/reporter.py).
const PROFESSORS_RESULTS: ResultColumn[] = [
  { key: 'Professor', label: 'Professor' },
  { key: 'Carga horária mínima — semestre 1', group: 'Carga horária mínima (STL_min)', label: 'S1' },
  { key: 'Carga horária mínima — semestre 2', group: 'Carga horária mínima (STL_min)', label: 'S2' },
  { key: 'Carga horária mínima — média', group: 'Carga horária mínima (STL_min)', label: 'Média' },
  { key: 'Carga horária atribuída — semestre 1 (STL_p1)', group: 'Carga horária atribuída (STL)', label: 'S1' },
  { key: 'Carga horária atribuída — semestre 2 (STL_p2)', group: 'Carga horária atribuída (STL)', label: 'S2' },
  { key: 'Carga horária atribuída — média', group: 'Carga horária atribuída (STL)', label: 'Média' },
  { key: 'Peso anual médio (W_p)', group: 'Peso anual médio', label: '(W)' },
  { key: 'Disciplinas diferentes (N_p)', group: 'Disciplinas diferentes', label: '(N + PRE + PDS)' },
  { key: 'Carga horária excedente (TO_p)', group: 'Carga horária excedente', label: '(TO)' },
  { key: 'Desbalanceamento (Δ_p)', group: 'Desbalanceamento', label: '(Δ)' },
];

/**
 * Columns the charts read but a reader has no use for, so no table shows them.
 * The PRE and PDS terms are shown inside the N cell instead.
 */
export const HIDDEN_COLUMNS: ReadonlySet<string> = new Set([
  'Categoria', METRIC_COLUMNS.preassigned.single, METRIC_COLUMNS.pds.single,
]);

/**
 * A discipline count as "N + PRE + PDS", each term shown only when it adds
 * something. PDS is named rather than written as 1, or "3 + 1" could be either
 * term. Undefined leaves the cell as it is: a blank N has nothing to add to,
 * and a result stored before the API reported the terms has none.
 */
export function withPreAndPds(
  row: Record<string, unknown>, key: string, preKey: string, pdsKey: string,
): string | undefined {
  const count = row[key];
  if (count === null || count === undefined || count === '') return undefined;
  if (!(preKey in row) || !(pdsKey in row)) return undefined;
  const terms = [formatCell(count)];
  if (Number(row[preKey]) > 0) terms.push(formatCell(row[preKey]));
  if (Number(row[pdsKey]) > 0) terms.push('PDS');
  return terms.join(' + ');
}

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
