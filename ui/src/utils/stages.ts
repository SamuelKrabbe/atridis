/** Seconds budgeted for each of the four stages, in run order */
export type StageTimes = [number, number, number, number];

/** The lexicographic stages in run order, worded as the results tables word them */
export const STAGES: readonly { label: string; sense: 'maximizar' | 'minimizar' }[] = [
  { label: 'Objetivo 1 (satisfação global)', sense: 'maximizar' },
  { label: 'Objetivo 2 (equilíbrio da satisfação)', sense: 'maximizar' },
  { label: 'Objetivo 3 (fragmentação global)', sense: 'minimizar' },
  { label: 'Objetivo 4 (equilíbrio da fragmentação)', sense: 'minimizar' },
];

/** True for four finite budgets of at least a second each */
export function isStageTimes(value: unknown): value is StageTimes {
  return Array.isArray(value) && value.length === 4
    && value.every(time => typeof time === 'number' && Number.isFinite(time) && time >= 1);
}

export function sameStageTimes(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((time, index) => time === b[index]);
}

/** `times` with the budget of stage `index` replaced */
export function withStageTime(times: StageTimes, index: number, time: number): StageTimes {
  const next: StageTimes = [...times];
  next[index] = time;
  return next;
}

export function totalTime(times: readonly number[]): number {
  return times.reduce((sum, time) => sum + time, 0);
}

/** Seconds as minutes and seconds, e.g. "6 min", "6 min 50 s", "45 s" */
export function formatDuration(seconds: number): string {
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (minutes === 0) return `${rest} s`;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}
