// Só para exibição: as exportações mantêm o ponto decimal da API, pois uma vírgula partiria
// a célula do CSV em duas.

const DECIMAL_LIKE = /^-?\d+\.\d+$/;

export const NUMBER_LOCALE = 'pt-BR';

/**
 * Opções dos campos numéricos, sem separador de milhar: quem conhece os
 * arquivos exportados leria "1.500" como um e meio
 */
export const NUMBER_FORMAT_OPTIONS: Intl.NumberFormatOptions = {
  useGrouping: false,
  maximumFractionDigits: 2,
};

/**
 * `true` se `value` é um número finito. Um campo vazio vale NaN, que o JSON do
 * sessionStorage grava como null.
 */
export function isFilled(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Número com vírgula decimal, sem mudar os dígitos */
export function formatDecimal(value: number): string {
  return String(value).replace('.', ',');
}

/** Número com `digits` casas e vírgula decimal */
export function formatFixed(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

/**
 * Normaliza texto colado num campo numérico para dígitos e vírgula decimal.
 * Com os dois separadores, o último é o decimal; um separador sozinho também,
 * pois os arquivos exportados escrevem "1.5" e nunca agrupam milhar.
 */
export function normalizePastedNumber(text: string): string {
  const compact = text.replace(/\s/g, '');
  const lastPoint = compact.lastIndexOf('.');
  const lastComma = compact.lastIndexOf(',');
  if (lastPoint === -1 && lastComma === -1) return compact;

  const decimal = lastPoint > lastComma ? '.' : ',';
  const group = decimal === '.' ? ',' : '.';
  let digits = compact.split(group).join('');
  if (digits.split(decimal).length > 2) digits = digits.split(decimal).join('');
  return digits.replace(decimal, ',');
}

/**
 * Célula de tabela como exibida: decimal ganha vírgula, o resto passa igual.
 * Valores do relatório chegam como strings, então uma string que é só um
 * decimal conta como número.
 */
export function formatCell(raw: unknown): string {
  if (typeof raw === 'number') return formatDecimal(raw);
  const text = String(raw ?? '');
  return DECIMAL_LIKE.test(text.trim()) ? text.replace('.', ',') : text;
}
