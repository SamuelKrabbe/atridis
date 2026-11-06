import Papa from 'papaparse';
import type { Professor } from '@/types';
import { DEFAULTS } from '@/utils/defaults';
import { countLabel } from '@/utils/edit/format';

/** Uma categoria de professor, como definida no diálogo de configurações */
export interface CategoryDefinition {
  /** Valor normalizado da coluna Categoria da planilha de professores */
  code: string;
  /** Exibido no lugar do código; vazio mostra o código */
  name: string;
  /** Vem marcada entre as categorias excluídas na configuração do otimizador */
  excludedByDefault: boolean;
}

/** Categorias de um navegador que ainda não gravou nenhuma */
export const DEFAULT_CATEGORIES: CategoryDefinition[] = DEFAULTS.categories;

/** Espelha Constants.RESERVED_CATEGORY_CODES da API: altere os dois juntos */
export const RESERVED_CATEGORY_CODES: ReadonlySet<string> = new Set([
  '#N/A', '#N/A N/A', '#NA', '-1.#IND', '-1.#QNAN', '-NAN', '1.#IND',
  '1.#QNAN', '<NA>', 'N/A', 'NA', 'NAN', 'NONE', 'NULL',
]);

/** Colunas do arquivo que o diálogo de configurações exporta e importa */
export const CATEGORY_CSV_COLUMNS = ['Código', 'Nome', 'Excluída por padrão'] as const;

/** Categoria como a API compara: sem espaços nas pontas, em maiúsculas */
export function normalizeCategory(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

/** Códigos que uma configuração nova do otimizador deixa fora dos objetivos */
export function defaultExcludedCategories(definitions: CategoryDefinition[]): string[] {
  return definitions.filter(d => d.excludedByDefault).map(d => d.code);
}

/** `true` se ambos têm os mesmos códigos, em qualquer ordem */
export function sameCodeSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every(code => b.includes(code));
}

/** `true` se ambos definem as mesmas categorias, na mesma ordem */
export function sameCategories(a: CategoryDefinition[], b: CategoryDefinition[]): boolean {
  return a.length === b.length && a.every((d, i) => (
    d.code === b[i].code && d.name === b[i].name && d.excludedByDefault === b[i].excludedByDefault
  ));
}

/** Nome da categoria, ou o código se nenhuma definição a nomeia */
export function categoryLabel(definitions: CategoryDefinition[], code: string): string {
  const name = definitions.find(d => d.code === code)?.name.trim();
  return name ? name : code;
}

/**
 * As categorias definidas e depois qualquer outra usada na planilha ou já
 * selecionada: um código selecionado fora das opções não poderia ser desmarcado.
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
 * Por que a definição em `index` não pode ser salva, ou null se pode. A API
 * recusa os mesmos códigos na planilha de professores.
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
  // As categorias excluídas vão à API num parâmetro separado por vírgulas.
  if (code.includes(',')) return 'Um código não pode conter vírgula.';
  if (definitions.some((d, i) => i < index && normalizeCategory(d.code) === code)) {
    return `${code} já está definido acima.`;
  }
  return null;
}

/** As definições no formato que `parseCategoriesCSV` lê, com as marcas como 1 ou 0 */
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
 * Lê o formato de `categoriesToCSV` por posição de coluna; o cabeçalho é pulado,
 * nunca lido. Lança Error na primeira linha inválida: o arquivo entra inteiro
 * ou não entra.
 */
export function parseCategoriesCSV(text: string): CategoryDefinition[] {
  // Sem dynamicTyping: um código como "01" precisa continuar texto.
  const { data } = Papa.parse<string[]>(text.trim(), { header: false });
  const [header, ...rows] = data;
  if (!header || header.every(cell => cell.trim() === '')) {
    throw new Error('O arquivo está vazio.');
  }
  if (header.length !== CATEGORY_CSV_COLUMNS.length) {
    throw new Error(
      `O arquivo tem ${countLabel(header.length, 'coluna', 'colunas')}; eram esperadas ${CATEGORY_CSV_COLUMNS.length}, `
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
    if (error) throw new Error(`Linha ${line}: ${error}`);
  });
  return definitions;
}
