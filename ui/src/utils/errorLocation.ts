import type { ApiTarget } from '@/types/solver';

/** The input tabs an error can send the user to */
export type DataTabId =
  | 'professors' | 'disciplines' | 'classes' | 'preferences' | 'eligibility';

export const DATA_TAB_LABELS: Record<DataTabId, string> = {
  professors: 'Professores',
  disciplines: 'Disciplinas',
  classes: 'Turmas',
  preferences: 'Preferências',
  eligibility: 'Elegibilidade',
};

/** A target the UI knows how to open */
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

/** Null for a target naming a sheet this build has no tab for */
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

/** The targets the UI can open, dropping any on a sheet this build has no tab for */
export function toLocations(targets: ApiTarget[] | undefined): ErrorLocation[] {
  if (!Array.isArray(targets)) return [];
  return targets
    .map(toLocation)
    .filter((location): location is ErrorLocation => location !== null);
}

/** `Turmas L7`, `Elegibilidade L4 C7`, or `Abrir Professores` when no row is named */
export function locationLabel(location: ErrorLocation): string {
  const sheet: string = DATA_TAB_LABELS[location.tab];
  if (location.line === null) return `Abrir ${sheet}`;
  if (location.column === null) return `${sheet} L${location.line}`;
  return `${sheet} L${location.line} C${location.column}`;
}

/** The jump button's tooltip: `locationLabel` spelled out */
export function locationTitle(location: ErrorLocation): string {
  const sheet: string = DATA_TAB_LABELS[location.tab];
  if (location.line === null) return `Abrir ${sheet}`;
  if (location.column === null) return `Abrir ${sheet} na linha ${location.line} do CSV`;
  return `Abrir ${sheet} na linha ${location.line} do CSV, coluna ${location.column}`;
}

/** Identifies a pending jump, so only the button clicked shows a spinner. */
export function locationKey(location: ErrorLocation): string {
  return [location.tab, location.line, location.column, location.rowKey, location.colKey]
    .join('|');
}
