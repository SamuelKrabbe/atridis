import type { ApiTarget } from '@/types/solver';

/** Abas de entrada para onde um erro pode levar o usuário */
export type DataTabId =
  | 'professors' | 'disciplines' | 'classes' | 'preferences' | 'eligibility';

export const DATA_TAB_LABELS: Record<DataTabId, string> = {
  professors: 'Professores',
  disciplines: 'Disciplinas',
  classes: 'Turmas',
  preferences: 'Preferências',
  eligibility: 'Elegibilidade',
};

/** Um destino que a UI sabe abrir */
export interface ErrorLocation {
  tab: DataTabId;
  line: number | null;
  column: number | null;
  rowKey: string | null;
  colKey: string | null;
}

function isDataTab(sheet: string): sheet is DataTabId {
  return sheet in DATA_TAB_LABELS;
}

/** null se o destino nomeia uma planilha sem aba nesta versão */
export function toLocation(target: ApiTarget): ErrorLocation | null {
  if (!target || typeof target.sheet !== 'string' || !isDataTab(target.sheet)) return null;
  return {
    tab: target.sheet,
    line: target.line ?? null,
    column: target.column ?? null,
    rowKey: target.row_key ?? null,
    colKey: target.col_key ?? null,
  };
}

/** Os destinos que a UI sabe abrir; descarta planilhas sem aba */
export function toLocations(targets: ApiTarget[] | undefined): ErrorLocation[] {
  if (!Array.isArray(targets)) return [];
  return targets
    .map(toLocation)
    .filter((location): location is ErrorLocation => location !== null);
}

/** `Turmas L7`, `Elegibilidade L4 C7`, ou `Abrir Professores` quando nenhuma linha é nomeada */
export function locationLabel(location: ErrorLocation): string {
  const sheet: string = DATA_TAB_LABELS[location.tab];
  if (location.line === null) return `Abrir ${sheet}`;
  if (location.column === null) return `${sheet} L${location.line}`;
  return `${sheet} L${location.line} C${location.column}`;
}

/** Dica do botão de salto: `locationLabel` por extenso */
export function locationTitle(location: ErrorLocation): string {
  const sheet: string = DATA_TAB_LABELS[location.tab];
  if (location.line === null) return `Abrir ${sheet}`;
  if (location.column === null) return `Abrir ${sheet} na linha ${location.line} do CSV`;
  return `Abrir ${sheet} na linha ${location.line} do CSV, coluna ${location.column}`;
}

/** Identifica um salto pendente, para só o botão clicado mostrar carregamento */
export function locationKey(location: ErrorLocation): string {
  return [location.tab, location.line, location.column, location.rowKey, location.colKey]
    .join('|');
}
