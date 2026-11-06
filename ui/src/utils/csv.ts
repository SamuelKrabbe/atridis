import Papa from 'papaparse';
import { TEXT_COLUMNS } from '@/utils/sheetColumns';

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
 * Linhas indexadas por posição em `columns`. As colunas de `TEXT_COLUMNS` ficam texto, vazias
 * como null; nas demais as células numéricas chegam como números. O cabeçalho é contado,
 * nunca lido.
 *
 * Lança SheetLayoutError se o cabeçalho não tiver tantas colunas quanto
 * `columns`: toda célula cairia sob a chave errada.
 */
export function parseSheetCSV<T>(text: string, columns: readonly string[]): T[] {
  const result = Papa.parse<unknown[]>(text.trim(), {
    header: false,
    skipEmptyLines: true,
    // Um código como "007" perderia os zeros à esquerda e deixaria de casar com a elegibilidade.
    dynamicTyping: (index) => !TEXT_COLUMNS.has(columns[Number(index)]),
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
    Object.fromEntries(columns.map((key, index) => {
      const cell = cells[index];
      return [key, cell === undefined || (cell === '' && TEXT_COLUMNS.has(key)) ? null : cell];
    })) as T
  );
}

/** Serializa na ordem de `columns` ou, sem ela, na das chaves da primeira linha */
export function toCSV<T>(data: T[], columns?: readonly string[]): string {
  if (!data.length) return '';
  return Papa.unparse(data, columns ? { columns: [...columns] } : undefined);
}

/** Erro de um arquivo que não é UTF-8 válido, como o servidor também recusa */
export class EncodingError extends Error {
  constructor() {
    super('O arquivo não está em UTF-8. Salve-o como CSV UTF-8 e importe de novo.');
    this.name = 'EncodingError';
  }
}

/** Decodifica UTF-8 sem BOM. Lança EncodingError em vez de trocar bytes inválidos por "�". */
export function decodeUtf8(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new EncodingError();
  }
}

/** Lê um arquivo como texto UTF-8. Lança EncodingError se os bytes não forem UTF-8 válido. */
export async function readFileAsText(file: File): Promise<string> {
  return decodeUtf8(await file.arrayBuffer());
}
