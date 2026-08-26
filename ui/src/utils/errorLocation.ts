/** The data tabs backed by a DataTable, so a CSV line number can be scrolled to. */
export type DataTabId = 'professors' | 'disciplines' | 'classes' | 'preferences';

export const DATA_TAB_LABELS: Record<DataTabId, string> = {
  professors: 'Professors',
  disciplines: 'Disciplines',
  classes: 'Classes',
  preferences: 'Preferences',
};

export interface ErrorLocation {
  sheet: DataTabId;
  lines: number[];
}

const SHEET_BY_NAME: Record<string, DataTabId> = {
  Professors: 'professors',
  Disciplines: 'disciplines',
  Classes: 'classes',
  Preferences: 'preferences',
};

const SHEET_BY_ENTITY: Record<string, DataTabId> = {
  professor: 'professors',
  discipline: 'disciplines',
  class: 'classes',
  preference: 'preferences',
};

/**
 * The sheet a message names right next to its line number. Covers both the quoted form
 * (`in the 'Classes' spreadsheet`) and the bare one (`in Classes does not exist`), which
 * matters because that second message goes on to name a *different* sheet.
 */
const SHEET_NEAR_LINE = /on CSV line \d+ in (?:the )?'?(Professors|Disciplines|Classes|Preferences)'?/;
const DUPLICATE_ENTITY = /^Duplicate (professor|discipline|class|preference) found\b/;
const SINGLE_LINE = /on CSV line (\d+)/;
const LINE_LIST = /on CSV lines:\s*([\d,\s]+)/;

function findSheet(message: string): DataTabId | null {
  const named = SHEET_NEAR_LINE.exec(message);
  if (named) return SHEET_BY_NAME[named[1]];

  const duplicate = DUPLICATE_ENTITY.exec(message);
  if (duplicate) return SHEET_BY_ENTITY[duplicate[1]];

  if (/^Referential Integrity Failed: Preference\b/.test(message)) return 'preferences';
  if (/^Referential Integrity Failed: Class in\b/.test(message)) return 'classes';

  return null;
}

function findLines(message: string): number[] {
  const list = LINE_LIST.exec(message);
  if (list) {
    return list[1]
      .split(',')
      .map((part: string) => Number(part.trim()))
      .filter((n: number) => Number.isInteger(n) && n > 0);
  }

  const single = SINGLE_LINE.exec(message);
  if (single) return [Number(single[1])];

  return [];
}

/**
 * Reads the sheet and CSV line(s) out of an API validation message so the UI can offer a
 * jump to the offending row. Returns null for the messages that name no row at all — the
 * V1-V6 bound checks, the eligibility matrix errors and the schema/column checks.
 */
export function parseErrorLocation(message: string): ErrorLocation | null {
  const sheet: DataTabId | null = findSheet(message);
  if (!sheet) return null;

  const lines: number[] = findLines(message);
  if (lines.length === 0) return null;

  return { sheet, lines };
}
