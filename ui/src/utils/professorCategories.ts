import Papa from 'papaparse';
import type { Professor } from '@/types';
import { DEFAULTS } from '@/utils/defaults';

/** One professor category, as the settings dialog defines it */
export interface CategoryDefinition {
  /** What the Professors sheet's Category column holds, normalized */
  code: string;
  /** Shown wherever the code would be; blank falls back to the code */
  name: string;
  /** Pre-checked among Solver Setup's excluded categories */
  excludedByDefault: boolean;
}

/** The categories a browser starts with before anything is saved */
export const DEFAULT_CATEGORIES: CategoryDefinition[] = DEFAULTS.categories;

/** Mirrors the API's Constants.RESERVED_CATEGORY_CODES. */
export const RESERVED_CATEGORY_CODES: ReadonlySet<string> = new Set([
  '#N/A', '#N/A N/A', '#NA', '-1.#IND', '-1.#QNAN', '-NAN', '1.#IND',
  '1.#QNAN', '<NA>', 'N/A', 'NA', 'NAN', 'NONE', 'NULL',
]);

/** Column order of the file the settings dialog exports and imports */
export const CATEGORY_CSV_COLUMNS = ['Código', 'Nome', 'Excluída por padrão'] as const;

/** A category as the API compares it: trimmed, upper case */
export function normalizeCategory(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

/** The codes a fresh Solver Setup leaves out of the objectives */
export function defaultExcludedCategories(definitions: CategoryDefinition[]): string[] {
  return definitions.filter(d => d.excludedByDefault).map(d => d.code);
}

/** True when both hold the same codes, in any order */
export function sameCodeSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every(code => b.includes(code));
}

/** True when both define the same categories, in the same order */
export function sameCategories(a: CategoryDefinition[], b: CategoryDefinition[]): boolean {
  return a.length === b.length && a.every((d, i) => (
    d.code === b[i].code && d.name === b[i].name && d.excludedByDefault === b[i].excludedByDefault
  ));
}

/** The category's name, or its code when no definition names it */
export function categoryLabel(definitions: CategoryDefinition[], code: string): string {
  const name = definitions.find(d => d.code === code)?.name.trim();
  return name ? name : code;
}

/**
 * Every category worth offering: the defined ones, then any other the sheet
 * uses or that is already selected. A selected code missing from the options
 * would stay excluded with no way to see or clear it.
 */
export function categoryOptions(
  definitions: CategoryDefinition[],
  professors: Professor[],
  selected: string[],
): string[] {
  const defined = definitions.map(d => d.code);
  const others = new Set<string>(
    [...professors.map(p => normalizeCategory(p.Categoria)), ...selected.map(normalizeCategory)]
      .filter(code => code !== '' && !defined.includes(code))
  );
  return [...defined, ...[...others].sort()];
}

/**
 * Why the definition at `index` cannot be saved as it is, or null when it can.
 * The API refuses the same codes in the Professors sheet.
 */
export function categoryCodeError(
  definitions: CategoryDefinition[],
  index: number,
): string | null {
  const code = normalizeCategory(definitions[index].code);
  if (code === '') return 'Informe um código.';
  if (RESERVED_CATEGORY_CODES.has(code)) {
    return `${code} é como o pandas grafa uma célula vazia, então não pode ser um código.`;
  }
  // The excluded categories reach the API as one comma-separated parameter.
  if (code.includes(',')) return 'Um código não pode conter vírgula.';
  if (definitions.some((d, i) => i < index && normalizeCategory(d.code) === code)) {
    return `${code} já está definido acima.`;
  }
  return null;
}

/** The definitions as `parseCategoriesCSV` reads them back, flags as 1 or 0 */
export function categoriesToCSV(definitions: CategoryDefinition[]): string {
  return Papa.unparse({
    fields: [...CATEGORY_CSV_COLUMNS],
    data: definitions.map(d => [d.code, d.name, d.excludedByDefault ? 1 : 0]),
  });
}

function parseFlag(raw: string | undefined): boolean | null {
  const value = (raw ?? '').trim().toLowerCase();
  if (['1', 'true', 'yes'].includes(value)) return true;
  if (['0', 'false', 'no', ''].includes(value)) return false;
  return null;
}

/**
 * Reads a file in the shape `categoriesToCSV` writes, by column position like
 * the sheets. The header line is counted, never read.
 *
 * Throws an Error naming the line of the first row it cannot use, so a file is
 * taken whole or not at all.
 */
export function parseCategoriesCSV(text: string): CategoryDefinition[] {
  // No dynamicTyping: a code such as "01" has to stay the text it is.
  const { data } = Papa.parse<string[]>(text.trim(), { header: false });
  const [header, ...rows] = data;
  if (!header || header.every(cell => cell.trim() === '')) {
    throw new Error('O arquivo está vazio.');
  }
  if (header.length !== CATEGORY_CSV_COLUMNS.length) {
    throw new Error(
      `O arquivo tem ${header.length} coluna(s), quando o esperado são ${CATEGORY_CSV_COLUMNS.length}, `
        + `nesta ordem: ${CATEGORY_CSV_COLUMNS.join(', ')}.`
    );
  }

  const definitions: CategoryDefinition[] = [];
  rows.forEach((cells, i) => {
    if (cells.every(cell => cell.trim() === '')) return;
    const line = i + 2;
    const excludedByDefault = parseFlag(cells[2]);
    if (excludedByDefault === null) {
      throw new Error(`Linha ${line}: "Excluída por padrão" deve ser 1 ou 0, e não "${cells[2]}".`);
    }
    definitions.push({
      code: normalizeCategory(cells[0]),
      name: (cells[1] ?? '').trim(),
      excludedByDefault,
    });
    const error = categoryCodeError(definitions, definitions.length - 1);
    if (error) throw new Error(`Line ${line}: ${error}`);
  });
  return definitions;
}
