/** Legenda de uma marca sob a barra de carga */
export interface TickLabel {
  text: string;
  /** Posição da marca a partir da borda esquerda da barra, em px */
  x: number;
  /** Lado da marca em que fica o texto */
  side: 'before' | 'after';
}

/** Espaço entre uma marca e sua legenda, em px */
const GAP = 4;

/** Distância mínima entre duas legendas, em px; abaixo disso, elas se fundem */
const CLEARANCE = 6;

/**
 * Posiciona as legendas das marcas de mínimo e máximo: o mínimo antes da sua
 * marca e o máximo depois, invertidas na borda da barra e fundidas quando se
 * tocariam. `measure` dá a largura de um texto em px.
 *
 * `maxX` null indica mínimo e máximo coincidentes; `maxText` legenda os dois.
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
