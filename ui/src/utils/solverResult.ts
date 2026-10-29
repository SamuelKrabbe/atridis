import Papa from 'papaparse';
import type { Content } from '@/types/solver';

/**
 * Report rows keyed by the header line, left as strings. Every header key is
 * present on every row, so a short line reads as empty rather than undefined.
 */
export function parseCSV(csv: string): Record<string, string>[] {
  const parsed = Papa.parse<Record<string, string>>(csv.trim(), {
    header: true,
    skipEmptyLines: true,
  });
  const headers: string[] = parsed.meta.fields ?? [];
  return parsed.data.map(row =>
    Object.fromEntries(headers.map((h): [string, string] => [h, row[h] ?? '']))
  );
}

export function toRows(content: Content): Record<string, unknown>[] {
  return parseCSV(content as string);
}

export function toCSVString(content: Content): string {
  return content as string;
}

export function toJSONString(content: Content): string {
  return JSON.stringify(parseCSV(content as string), null, 2);
}

/** Local time as YYYY_MM_DD_HH_MM_SS, for download filenames */
export function timestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}_${pad(now.getMonth() + 1)}_${pad(now.getDate())}_${pad(now.getHours())}_${pad(now.getMinutes())}_${pad(now.getSeconds())}`;
}

/** Prepends a BOM, which is what makes Excel open the file as UTF-8. */
export function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob(['\uFEFF' + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export type SheetFormat = 'csv' | 'json';

export const SHEET_FORMATS: { value: SheetFormat; label: string }[] = [
  { value: 'csv', label: 'CSV' },
  { value: 'json', label: 'JSON' },
];

/** One report as a file inside an export-all archive, BOM included as downloadText() adds it */
export function sheetEntry(
  text: string, filenameBase: string, format: SheetFormat,
): { name: string; data: Blob } {
  const mime = format === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
  return { name: `${filenameBase}.${format}`, data: new Blob(['﻿' + text], { type: mime }) };
}
