import type { CanTeachMatrix } from '@/types';

export function buildCanTeachCSV(matrix: CanTeachMatrix, profKeys: string[], discKeys: string[]): string {
  const header = ['', ...discKeys].join(',');
  const rows = profKeys.map(prof => {
    const cells = discKeys.map(d => (matrix[prof]?.[d] === 1 ? 1 : ''));
    return [prof, ...cells].join(',');
  });
  return [header, ...rows].join('\n');
}
