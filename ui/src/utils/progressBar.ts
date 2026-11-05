/** Uma cor por objetivo, na ordem da execução */
const OBJECTIVE_COLORS: string[] = [
  'hsl(217, 72%, 52%)',
  'hsl(38, 92%, 50%)',
  'hsl(187, 68%, 36%)',
  'hsl(288, 48%, 56%)',
];

/** Cor da faixa de um objetivo; recomeça se houver mais objetivos */
export function objectiveColor(index: number): string {
  return OBJECTIVE_COLORS[index % OBJECTIVE_COLORS.length];
}

/**
 * Qual objetivo rodava em `seconds` segundos de execução: o primeiro ainda não
 * terminado. O intervalo entre dois objetivos é do seguinte, que o otimizador
 * gasta preparando a etapa.
 */
export function objectiveAt(endings: (number | null)[], seconds: number): number {
  const index = endings.findIndex(end => end === null || seconds <= end);
  return index === -1 ? endings.length - 1 : index;
}
