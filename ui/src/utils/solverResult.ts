import Papa from 'papaparse';
import type { Content } from '@/types/solver';

/**
 * Linhas do relatório indexadas pelo cabeçalho, como strings. Toda linha tem
 * toda chave: numa linha curta, a célula que falta vem vazia, não undefined.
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

/** Hora local como YYYY_MM_DD_HH_MM_SS, para nomes de arquivos baixados */
export function timestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}_${pad(now.getMonth() + 1)}_${pad(now.getDate())}_${pad(now.getHours())}_${pad(now.getMinutes())}_${pad(now.getSeconds())}`;
}

/** Antepõe um BOM para o Excel abrir o arquivo como UTF-8 */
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

/** Um relatório como arquivo do pacote de exportação, com o BOM de downloadText() */
export function sheetEntry(
  text: string, filenameBase: string, format: SheetFormat,
): { name: string; data: Blob } {
  const mime = format === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
  return { name: `${filenameBase}.${format}`, data: new Blob(['﻿' + text], { type: mime }) };
}
