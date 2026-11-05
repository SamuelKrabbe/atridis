import Papa from 'papaparse';

/** Linhas indexadas pelo cabeçalho; com `dynamicTyping`, colunas numéricas chegam como números */
export function parseCSV<T>(text: string): T[] {
  const result = Papa.parse<T>(text.trim(), {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });
  return result.data;
}

function columnCount(n: number): string {
  return `${n} ${n === 1 ? 'coluna' : 'colunas'}`;
}

/** Planilha cujo número de colunas não bate com o layout esperado */
export class SheetLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetLayoutError';
  }
}

/**
 * Linhas indexadas por posição em `columns`, tipadas como em `parseCSV`. O
 * cabeçalho é contado, nunca lido.
 *
 * Lança SheetLayoutError se o cabeçalho não tiver tantas colunas quanto
 * `columns`: toda célula cairia sob a chave errada.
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
      `O arquivo tem ${columnCount(header.length)}; eram esperadas ${columns.length}, `
        + `nesta ordem: ${columns.join(', ')}.`
    );
  }
  return rows.map(cells =>
    Object.fromEntries(columns.map((key, index) => [key, cells[index] ?? null])) as T
  );
}

/** Serializa na ordem de `columns` ou, sem ela, na das chaves da primeira linha */
export function toCSV<T>(data: T[], columns?: readonly string[]): string {
  if (!data.length) return '';
  return Papa.unparse(data, columns ? { columns: [...columns] } : undefined);
}

/** Lê um arquivo como texto UTF-8. Rejeita com o ProgressEvent do leitor, não com um Error. */
export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}
