import type { Professor } from '@/types';

/** Display names of the categories the Professors sheet is known to use, in menu order */
export const CATEGORY_NAMES: Record<string, string> = {
  Q: 'Quadro',
  S: 'Substitute',
  V: 'Volunteer',
  E: 'External',
};

/** Mirrors the API's SolverDefaults.excluded_categories. */
export const DEFAULT_EXCLUDED_CATEGORIES: string[] = ['S', 'V', 'E'];

/** A category as the API compares it: trimmed, upper case */
export function normalizeCategory(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

/** The category's display name, or its code when no name is known for it yet */
export function categoryLabel(code: string): string {
  return Object.hasOwn(CATEGORY_NAMES, code) ? CATEGORY_NAMES[code] : code;
}

/**
 * Every category worth offering: the known ones, then any other the sheet uses
 * or that is already selected. A selected code missing from the options would
 * stay excluded with no way to see or clear it.
 */
export function categoryOptions(professors: Professor[], selected: string[]): string[] {
  const known = Object.keys(CATEGORY_NAMES);
  const others = new Set<string>(
    [...professors.map(p => normalizeCategory(p.Categoria)), ...selected.map(normalizeCategory)]
      .filter(code => code !== '' && !known.includes(code))
  );
  return [...known, ...[...others].sort()];
}

/** Aliases of the professors whose category is among `excluded` */
export function excludedAliases(professors: Professor[], excluded: string[]): Set<string> {
  const codes = new Set(excluded.map(normalizeCategory));
  return new Set(
    professors
      .filter(p => codes.has(normalizeCategory(p.Categoria)))
      .map(p => String(p.Abreviação))
  );
}
