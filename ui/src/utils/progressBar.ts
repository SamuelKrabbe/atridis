/**
 * One colour per objective, in run order.
 *
 * Neighbours are far apart in hue and in lightness, so consecutive bands stay
 * apart under red-green colour blindness and in a greyscale print.
 */
const OBJECTIVE_COLORS: string[] = [
  'hsl(217, 72%, 52%)',
  'hsl(38, 92%, 50%)',
  'hsl(187, 68%, 36%)',
  'hsl(288, 48%, 56%)',
];

/** The colour of one objective's band. Wraps if a run ever has more. */
export function objectiveColor(index: number): string {
  return OBJECTIVE_COLORS[index % OBJECTIVE_COLORS.length];
}

/**
 * Which objective was running at `seconds` into the run.
 *
 * Objectives end in order, so the first one still unfinished at that point owns
 * it. Time between two objectives falls to the later one, which is where the
 * solver spends it: adding hints and loosening bounds for the stage to come.
 */
export function objectiveAt(endings: (number | null)[], seconds: number): number {
  const index = endings.findIndex(end => end === null || seconds <= end);
  return index === -1 ? endings.length - 1 : index;
}
