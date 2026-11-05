import type { Content, EvaluationResponse } from '@/types/solver';
import { sheetEntry, toCSVString, toJSONString, type SheetFormat } from '@/utils/solverResult';
import type { ZipEntry } from '@/utils/zip';

export type EvaluationSheet = 'solution' | 'global_results' | 'professors_results' | 'distribution_results';

/** As tabelas de uma avaliação. O tempo de execução fica de fora: nada foi otimizado. */
export const EVALUATION_SHEETS: readonly { key: EvaluationSheet; label: string }[] = [
  { key: 'solution', label: 'Solução' },
  { key: 'global_results', label: 'Resultados globais' },
  { key: 'professors_results', label: 'Resultados por professor' },
  { key: 'distribution_results', label: 'Distribuição detalhada' },
];

/** Uma tabela da avaliação; `undefined` se a resposta não a traz */
export function evaluationSheet(result: EvaluationResponse, key: EvaluationSheet): Content | undefined {
  return key === 'solution' ? result.solution?.content : result.reports?.[key];
}

/** As tabelas que `result` traz, na ordem das abas */
export function availableSheets(result: EvaluationResponse): (typeof EVALUATION_SHEETS)[number][] {
  return EVALUATION_SHEETS.filter(sheet => evaluationSheet(result, sheet.key) !== undefined);
}

/** As tabelas de `result` como arquivos do pacote de exportação, com `suffix` no nome */
export function evaluationEntries(
  result: EvaluationResponse, format: SheetFormat, suffix: string,
): ZipEntry[] {
  return availableSheets(result).map(({ key }) => {
    const content = evaluationSheet(result, key) as Content;
    const text = format === 'csv' ? toCSVString(content) : toJSONString(content);
    return sheetEntry(text, `${key}_${suffix}`, format);
  });
}
