import { formatFixed } from '@/utils/numberFormat';

/**
 * Rounds to `digits` decimals as the reports do (Python's `round`), which
 * works on the exact binary value: 2.675 is stored just below the tie, so it
 * reads 2.67. `toFixed` rounds that exact value too; scaling by 10^digits
 * first would round in floating point and invent ties (1/40 would read 0.02).
 * An exact tie is only possible when value·2^(digits+1) is an odd integer,
 * and there Python goes to the even neighbour where `toFixed` goes up.
 */
export function roundHalfEven(value: number, digits: number): number {
  const halves = value * 2 ** (digits + 1);
  if (Number.isInteger(halves) && Math.abs(halves % 2) === 1) {
    const floor = Math.floor(value * 10 ** digits);
    return (floor % 2 === 0 ? floor : floor + 1) / 10 ** digits;
  }
  return Number(value.toFixed(digits));
}

/** A number as the reports show it, with a decimal comma, or a dash where there is none */
export function fmt(value: number | null, digits: number = 2): string {
  return value === null || Number.isNaN(value)
    ? '—'
    : formatFixed(roundHalfEven(value, digits), digits);
}

/** "1 alteração", "3 alterações" */
export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
