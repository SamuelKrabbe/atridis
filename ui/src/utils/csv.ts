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

export function toCSV<T>(data: T[]): string {
  if (!data.length) return '';
  return Papa.unparse(data);
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}
