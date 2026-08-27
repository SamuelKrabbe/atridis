import type { Content } from '@/types/solver';

/** Splits on every comma, with none of the quoting rules utils/csv.ts honours. */
export function parseCSV(csv: string): Record<string, string>[] {
  const lines = csv.split('\n').filter(l => l.length > 0);
  if (lines.length === 0) return [];
  const headers = lines[0].split(',');
  return lines.slice(1).map(line => {
    const cells = line.split(',');
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    return row;
  });
}

export function toRows(content: Content): Record<string, unknown>[] {
  return parseCSV(content as string);
}

export function rowsToCSV(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  return [
    headers.join(','),
    ...rows.map(row => headers.map(h => row[h] ?? '').join(',')),
  ].join('\n');
}

export function toCSVString(content: Content): string {
  return content as string;
}

export function toJSONString(content: Content): string {
  return JSON.stringify(parseCSV(content as string), null, 2);
}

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
