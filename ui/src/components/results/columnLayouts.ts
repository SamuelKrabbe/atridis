import type { ResultColumn } from '@/components/results/ReportTable';

// API column names are too long for a readable table. Keys must match SolutionReporter's
// output (api/src/model/reporter.py).
const PROFESSORS_RESULTS: ResultColumn[] = [
  { key: 'Professor', label: 'Professor' },
  { key: 'Carga horária mínima — semestre 1', group: 'Carga horária mínima (STL_min)', label: 'S1' },
  { key: 'Carga horária mínima — semestre 2', group: 'Carga horária mínima (STL_min)', label: 'S2' },
  { key: 'Carga horária mínima — média', group: 'Carga horária mínima (STL_min)', label: 'Média' },
  { key: 'Carga horária excedente máxima', group: 'Carga horária excedente máxima', label: '(TO_max)' },
  { key: 'Desbalanceamento máximo', group: 'Desbalanceamento máximo', label: '(Δ_max)' },
  { key: 'Carga horária atribuída — semestre 1 (STL_p1)', group: 'Carga horária atribuída (STL)', label: 'S1' },
  { key: 'Carga horária atribuída — semestre 2 (STL_p2)', group: 'Carga horária atribuída (STL)', label: 'S2' },
  { key: 'Carga horária atribuída — média', group: 'Carga horária atribuída (STL)', label: 'Média' },
  { key: 'Carga horária excedente (TO_p)', group: 'Carga horária excedente', label: '(TO)' },
  { key: 'Desbalanceamento (Δ_p)', group: 'Desbalanceamento', label: '(Δ)' },
  { key: 'Disciplinas diferentes (N_p)', group: 'Disciplinas diferentes', label: '(N)' },
  { key: 'Peso anual médio (W_p)', group: 'Peso anual médio', label: '(W)' },
];

/** Columns the charts read but a reader has no use for, so no table shows them */
export const HIDDEN_COLUMNS: ReadonlySet<string> = new Set(['Categoria']);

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
