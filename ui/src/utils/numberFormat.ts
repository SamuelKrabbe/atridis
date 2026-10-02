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
 * A table cell as shown: a decimal number gets a comma, anything else passes
 * unchanged. Report values arrive as CSV strings, so a string that is only a
 * decimal number counts as one; codes, names and integers carry no point.
 */
export function formatCell(raw: unknown): string {
  if (typeof raw === 'number') return formatDecimal(raw);
  const text = String(raw ?? '');
  return DECIMAL_LIKE.test(text.trim()) ? text.replace('.', ',') : text;
}
