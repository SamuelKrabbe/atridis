import type { EligibilityMatrix } from '@/types';

/**
 * The matrix in the shape the API reads: an empty first header cell, one column
 * per discipline, and a blank rather than a 0 where the pair is not eligible
 */
export function buildEligibilityCSV(matrix: EligibilityMatrix, profKeys: string[], discKeys: string[]): string {
  const header = ['', ...discKeys].join(',');
  const rows = profKeys.map(prof => {
    const cells = discKeys.map(d => (matrix[prof]?.[d] === 1 ? 1 : ''));
    return [prof, ...cells].join(',');
  });
  return [header, ...rows].join('\n');
}

/**
 * Inverse of buildEligibilityCSV. The unnamed first column names the professor,
 * and only a cell holding the number 1 is kept, which is what parseCSV's
 * dynamic typing produces.
 */
export function buildEligibilityFromCSV(rows: Record<string, unknown>[]) {
  const matrix: EligibilityMatrix = {};
  rows.forEach(row => {
    const prof = row[""] as string;
    if (!prof) return;
    matrix[prof] = {};
    Object.keys(row).forEach(k => {
      if (k !== "" && row[k] === 1) {
        matrix[prof][k] = 1;
      }
    });
  });
  return matrix;
}
