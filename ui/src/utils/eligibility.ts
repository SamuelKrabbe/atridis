import type { EligibilityMatrix } from '@/types';

/**
 * A matriz no formato que a API lê: primeira célula do cabeçalho vazia, uma
 * coluna por disciplina e célula vazia, não 0, onde o par não é elegível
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
 * Inverso de buildEligibilityCSV. Só a célula com o número 1 conta, que é o que
 * a tipagem dinâmica de parseCSV produz.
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
