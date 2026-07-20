import type { EligibilityMatrix } from '@/types';

export function buildEligibilityCSV(matrix: EligibilityMatrix, profKeys: string[], discKeys: string[]): string {
  const header = ['', ...discKeys].join(',');
  const rows = profKeys.map(prof => {
    const cells = discKeys.map(d => (matrix[prof]?.[d] === 1 ? 1 : ''));
    return [prof, ...cells].join(',');
  });
  return [header, ...rows].join('\n');
}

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
