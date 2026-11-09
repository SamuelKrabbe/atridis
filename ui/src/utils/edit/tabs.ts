/** O que ocupa a tela abaixo da barra: o editor ou as planilhas e gráficos */
export type EditorTab = 'edit' | 'results';

/** Ordem das abas, que dá o sentido da transição entre elas */
export const EDITOR_TABS: readonly { value: EditorTab; label: string }[] = [
  { value: 'edit', label: 'Edição' },
  { value: 'results', label: 'Resultados' },
];

/** Ids que ligam cada aba ao seu painel */
export function tabIds(base: string, tab: EditorTab): { tab: string; panel: string } {
  return { tab: `${base}-tab-${tab}`, panel: `${base}-panel-${tab}` };
}
