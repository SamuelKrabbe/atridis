/**
 * Splits `total` squares across objectives in proportion to their shares.
 *
 * Every objective keeps at least one square: a 5% share would otherwise vanish
 * from the bar and take its label with it.
 */
export function squaresPerStage(shares: number[], total: number): number[] {
  if (shares.length === 0) return [];
  if (total <= shares.length) return shares.map(() => 1);

  const sum = shares.reduce((a, b) => a + b, 0) || 1;
  const spare = total - shares.length;
  const exact = shares.map(share => (share / sum) * spare);
  const counts = exact.map(value => Math.floor(value));

  let left = spare - counts.reduce((a, b) => a + b, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);

  for (const { index } of byRemainder) {
    if (left <= 0) break;
    counts[index] += 1;
    left -= 1;
  }

  return counts.map(count => count + 1);
}

/** Green through amber to red across the bar, so position and hue agree. */
export function squareColor(index: number, total: number): string {
  const hue = total <= 1 ? 120 : 120 - (120 * index) / (total - 1);
  return `hsl(${Math.round(hue)}, 62%, 45%)`;
}
