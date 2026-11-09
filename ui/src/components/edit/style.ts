/** Escala tipográfica do editor, mais densa que a do resto do app */
export const FONT_SIZE = { xs: '11px', sm: '12.5px', md: '14px', lg: '16px' } as const;

/** Largura das divisórias arrastáveis entre os painéis, em px */
export const GUTTER = 9;

/** Abaixo desta largura os três painéis se empilham e as divisórias somem */
export const STACK_BELOW = 960;

/** Media query do layout empilhado, para chave de prop `css` */
export const STACKED = `@media (max-width: ${STACK_BELOW - 0.02}px)`;

/** Media query do layout de três painéis, para chave de prop `css` */
export const SPLIT = `@media (min-width: ${STACK_BELOW}px)`;

/** Maior duração de `MOTION`, em ms */
export const MOTION_MS = 300;

export const MOTION = {
  enter: `${MOTION_MS}ms cubic-bezier(0.05, 0.7, 0.1, 1)`,
  exit: '200ms cubic-bezier(0.3, 0, 0.8, 0.15)',
  /** Algo que muda de lugar sem sair da tela, como o marcador de uma aba */
  move: '250ms cubic-bezier(0.2, 0, 0, 1)',
  /** Troca entre Edição e Resultados, com `edit-axis-*` */
  axis: '200ms cubic-bezier(0.2, 0, 0, 1) both',
} as const;

/** Duração da saída do editor, em ms */
export const CLOSE_MS = 120;

/** Anel de foco dos botões feitos à mão, que as receitas do Chakra não cobrem */
export const FOCUS_RING = {
  outline: '2px solid',
  outlineColor: 'brand.focusRing',
  outlineOffset: '1px',
  borderRadius: '4px',
} as const;

export function semesterColor(semester: number): string {
  return semester === 1 ? 'semester.s1' : 'semester.s2';
}
