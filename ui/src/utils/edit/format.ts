import { formatFixed } from '@/utils/numberFormat';

/**
 * Arredonda como o `round` do Python, que os relatórios usam. Ele opera sobre o
 * valor binário exato (2,675 vira 2,67), como `toFixed`; multiplicar antes por
 * 10^digits inventaria empates (1/40 viraria 0,02). Num empate exato, quando
 * value·2^(digits+1) é inteiro ímpar, o Python vai ao par e `toFixed` sobe.
 */
export function roundHalfEven(value: number, digits: number): number {
  const halves = value * 2 ** (digits + 1);
  if (Number.isInteger(halves) && Math.abs(halves % 2) === 1) {
    const floor = Math.floor(value * 10 ** digits);
    return (floor % 2 === 0 ? floor : floor + 1) / 10 ** digits;
  }
  return Number(value.toFixed(digits));
}

/** Número como os relatórios exibem, com vírgula decimal; traço quando não há valor */
export function fmt(value: number | null, digits: number = 2): string {
  return value === null || Number.isNaN(value)
    ? '—'
    : formatFixed(roundHalfEven(value, digits), digits);
}

/** "1 alteração", "3 alterações" */
export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
