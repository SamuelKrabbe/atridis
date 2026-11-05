/** One caption under the load bar, hung off a tick */
export interface TickLabel {
  text: string;
  /** Distance of its tick from the bar's left edge, in px */
  x: number;
  /** Which side of the tick the text sits on */
  side: 'before' | 'after';
}

/** Gap between a tick and its caption, in px */
const GAP = 4;

/** Least space two captions keep apart, in px; closer than this they merge */
const CLEARANCE = 6;

/**
 * Places the captions of the minimum and maximum ticks.
 *
 * Each hangs off its tick: the minimum before it and the maximum after, flipped
 * at the bar's edge, and merged into one when the two would touch. Pure, so the
 * bar can place them from measured widths without touching the DOM.
 *
 * `maxX` is null when the minimum and maximum coincide, and `maxText` then
 * captions both. `measure` gives a caption's width in px.
 */
export function placeTickLabels(
  barWidth: number,
  minX: number,
  maxX: number | null,
  minText: string,
  maxText: string,
  measure: (text: string) => number,
): TickLabel[] {
  if (maxX === null) {
    const overflows = minX + GAP + measure(maxText) > barWidth;
    return [{ text: maxText, x: minX, side: overflows ? 'before' : 'after' }];
  }

  const minWidth = measure(minText);
  const maxWidth = measure(maxText);
  const minSide = minX - GAP - minWidth < 0 ? 'after' : 'before';
  const maxSide = maxX + GAP + maxWidth > barWidth ? 'before' : 'after';

  const minRight = minSide === 'before' ? minX - GAP : minX + GAP + minWidth;
  const maxLeft = maxSide === 'before' ? maxX - GAP - maxWidth : maxX + GAP;
  if (minRight + CLEARANCE <= maxLeft) {
    return [
      { text: minText, x: minX, side: minSide },
      { text: maxText, x: maxX, side: maxSide },
    ];
  }

  const merged = `${minText} · ${maxText}`;
  const flip = maxSide === 'before' || maxX + GAP + measure(merged) > barWidth;
  return [{ text: merged, x: maxX, side: flip ? 'before' : 'after' }];
}
