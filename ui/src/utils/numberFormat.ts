// Display only: exports keep the API's decimal point, where a comma would
// split a CSV cell in two.

const DECIMAL_LIKE = /^-?\d+\.\d+$/;

/** Locale the number fields parse and print in */
export const NUMBER_LOCALE = 'pt-BR';

/**
 * Number-field options, without grouping: "1.500" s would read as one and a
 * half to anyone used to the exported files
 */
export const NUMBER_FORMAT_OPTIONS: Intl.NumberFormatOptions = {
  useGrouping: false,
  maximumFractionDigits: 2,
};

/** A number with a decimal comma, keeping the digits it already has */
export function formatDecimal(value: number): string {
  return String(value).replace('.', ',');
}

/** A number to a fixed count of decimals, with a decimal comma */
export function formatFixed(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

/**
 * Pasted text as a number field expects it: digits and one decimal comma.
 * Grouping is undone, since the fields print none. With both separators the
 * last is the decimal; a lone one is taken as decimal, because exported files
 * write "1.5" and never group.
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
 * A table cell as shown: a decimal number gets a comma, anything else passes
 * unchanged. Report values arrive as CSV strings, so a string that is only a
 * decimal number counts as one; codes, names and integers carry no point.
 */
export function formatCell(raw: unknown): string {
  if (typeof raw === 'number') return formatDecimal(raw);
  const text = String(raw ?? '');
  return DECIMAL_LIKE.test(text.trim()) ? text.replace('.', ',') : text;
}
