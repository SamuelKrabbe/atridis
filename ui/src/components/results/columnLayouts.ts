import type { ResultColumn } from '@/components/results/ReportTable';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { formatCell } from '@/utils/numberFormat';

// Rótulos curtos para os nomes de coluna da API. As chaves precisam bater com a saída de
// SolutionReporter (api/src/model/reporter.py).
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
 * Colunas que os gráficos leem mas nenhuma tabela mostra. PRE e PDS aparecem dentro da
 * célula N.
 */
export const HIDDEN_COLUMNS: ReadonlySet<string> = new Set([
  'Categoria', METRIC_COLUMNS.preassigned.single, METRIC_COLUMNS.pds.single,
]);

/**
 * Contagem de disciplinas como "N + PRE + PDS", cada termo só quando não é zero. PDS
 * aparece pelo nome, não como 1, senão "3 + 1" seria ambíguo. `undefined` deixa a célula
 * como está: N em branco, ou resultado guardado antes de a API enviar os termos.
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
 * Layout agrupado de um relatório, ou uma coluna plana por chave. Layout que cita coluna
 * ausente do payload é descartado: renomear uma coluna na API cai em silêncio na tabela
 * plana.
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
