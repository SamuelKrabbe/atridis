import Papa from 'papaparse';

/**
 * Rows keyed by the header line, with `dynamicTyping` on: a numeric column
 * arrives as numbers rather than strings.
 */
export function parseCSV<T>(text: string): T[] {
  const result = Papa.parse<T>(text.trim(), {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });
  return result.data;
}

/** A sheet whose column count does not match its layout */
export class SheetLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetLayoutError';
  }
}

/**
 * Rows keyed by position into `columns`, typed as `parseCSV` types them. The
 * header line is counted, never read.
 *
 * Throws a SheetLayoutError when the header's column count differs from
 * `columns`, since every cell after it would land under the wrong key.
 */
export function parseSheetCSV<T>(text: string, columns: readonly string[]): T[] {
  const result = Papa.parse<unknown[]>(text.trim(), {
    header: false,
    skipEmptyLines: true,
    dynamicTyping: true,
  });
  const [header, ...rows] = result.data;
  if (!header) return [];
  if (header.length !== columns.length) {
    throw new SheetLayoutError(
      `The file has ${header.length} column(s), expected ${columns.length}, in this order: `
        + `${columns.join(', ')}.`
    );
  }
  return rows.map(cells =>
    Object.fromEntries(columns.map((key, index) => [key, cells[index] ?? null])) as T
  );
}

/** Serializes rows in `columns` order when given, else in the first row's key order. */
export function toCSV<T>(data: T[], columns?: readonly string[]): string {
  if (!data.length) return '';
  return Papa.unparse(data, columns ? { columns: [...columns] } : undefined);
}

/** Reads a file as UTF-8 text. Rejects with the reader's ProgressEvent, not an Error. */
export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}
