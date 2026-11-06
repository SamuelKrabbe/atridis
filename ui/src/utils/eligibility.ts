import Papa from 'papaparse';
import type { EligibilityMatrix } from '@/types';

/**
 * A matriz no formato que a API lê: primeira célula do cabeçalho vazia, uma
 * coluna por disciplina e célula vazia, não 0, onde o par não é elegível.
 * Células com vírgula, aspas ou quebra de linha saem entre aspas.
 */
export function buildEligibilityCSV(matrix: EligibilityMatrix, profKeys: string[], discKeys: string[]): string {
  const header = ['', ...discKeys];
  const rows = profKeys.map(prof => [
    prof,
    ...discKeys.map(d => (matrix[prof]?.[d] === 1 ? '1' : '')),
  ]);
  return Papa.unparse([header, ...rows], { newline: '\n' });
}

function isMark(cell: string | undefined): boolean {
  return cell !== undefined && cell.trim() !== '' && Number(cell) === 1;
}

/**
 * Inverso de buildEligibilityCSV, por posição: a primeira coluna é o professor, o
 * cabeçalho dá as disciplinas, e só a célula com o número 1 conta. Os textos ficam como
 * estão, sem tipagem, para um código como "007" casar com a planilha.
 *
 * Lança Error se o arquivo está vazio, não tem coluna de disciplina ou não tem professor.
 */
export function parseEligibilityCSV(text: string): EligibilityMatrix {
  const { data } = Papa.parse<string[]>(text.trim(), { header: false, skipEmptyLines: true });
  const [header, ...rows] = data;
  if (!header) throw new Error('O arquivo está vazio.');
  if (header.length < 2) {
    throw new Error(
      'A primeira linha deve ter a coluna dos professores e uma coluna para cada disciplina.'
    );
  }
  if (rows.length === 0) throw new Error('O arquivo não tem nenhuma linha de professor.');

  const matrix: EligibilityMatrix = {};
  rows.forEach(cells => {
    const prof = cells[0];
    if (!prof) return;
    matrix[prof] = {};
    header.forEach((disc, index) => {
      if (index > 0 && disc !== '' && isMark(cells[index])) matrix[prof][disc] = 1;
    });
  });
  return matrix;
}
