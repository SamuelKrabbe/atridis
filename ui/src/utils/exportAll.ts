import { CHART_FORMATS, type ChartFormat } from '@/utils/chartExport';
import { SHEET_FORMATS, type SheetFormat } from '@/utils/solverResult';

export type ExportFormat = SheetFormat | ChartFormat;

/** Um tipo de arquivo do pacote, como planilhas ou gráficos, e seus formatos */
export interface ExportGroup<F extends string> {
  label: string;
  formats: { value: F; label: string }[];
  /** Por que o grupo não pode ser exportado agora; ausente se pode */
  unavailable?: string;
}

export function isChartFormat(format: ExportFormat): format is ChartFormat {
  return CHART_FORMATS.some(chart => chart.value === format);
}

/** Os grupos do "Exportar tudo" de uma tela de resultados */
export function resultExportGroups(chartsUnavailable?: string): ExportGroup<ExportFormat>[] {
  return [
    { label: 'Planilhas', formats: SHEET_FORMATS },
    { label: 'Gráficos', formats: CHART_FORMATS, unavailable: chartsUnavailable },
  ];
}
