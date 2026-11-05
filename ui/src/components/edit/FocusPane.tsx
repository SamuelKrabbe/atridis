import { memo, useEffect, useRef, type JSX } from 'react';
import { Box } from '@chakra-ui/react';
import { X } from 'lucide-react';
import { ProfessorCard } from '@/components/edit/ProfessorCard';
import { ToolButton } from '@/components/edit/primitives';
import { FONT_SIZE, STACKED } from '@/components/edit/style';
import type { EditModel } from '@/utils/edit/model';
import type { StatsByProfessor } from '@/utils/edit/stats';

/** Pede ao painel que role até um card */
export interface ScrollRequest {
  alias: string;
  /** Cresce a cada pedido, para pedir o mesmo card de novo ainda rolar até ele */
  serial: number;
}

interface FocusPaneProps {
  model: EditModel;
  /** Aliases dos cards abertos, do mais recente ao mais antigo */
  focus: string[];
  stats: StatsByProfessor;
  preview: StatsByProfessor | null;
  editing: boolean;
  original: string[];
  selected: number | null;
  pins: ReadonlySet<number>;
  scrollRequest: ScrollRequest | null;
  onPick: (cls: number) => void;
  onClose: (alias: string) => void;
  onCloseAll: () => void;
  onTake: (alias: string) => void;
}

/** Cards dos professores abertos, lado a lado até onde a largura permite */
export const FocusPane = memo(function FocusPane({
  model, focus, stats, preview, editing, original, selected, pins, scrollRequest,
  onPick, onClose, onCloseAll, onTake,
}: FocusPaneProps): JSX.Element {
  const pane = useRef<HTMLDivElement>(null);
  // Professor que a troca em hover não afeta mantém o mesmo objeto e fica sem
  // pré-visualização, então seu card não re-renderiza.
  const previewOf = (alias: string) => {
    const next = preview?.get(alias);
    return next && next !== stats.get(alias) ? next : null;
  };

  // Com mais de uma linha de cards, o card pedido pode estar fora da tela.
  useEffect(() => {
    if (!scrollRequest) return;
    const card = pane.current?.querySelector(`[data-card="${CSS.escape(scrollRequest.alias)}"]`);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    card?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }, [scrollRequest]);

  return (
    <Box
      ref={pane} as="section" aria-label="Professores em foco" minH={0} overflow="auto"
      css={{ [STACKED]: { overflow: 'visible' } }}
    >
      {focus.length > 1 && (
        <Box
          display="flex" alignItems="center" justifyContent="space-between"
          gap="8px" px="14px" pt="14px" fontSize={FONT_SIZE.sm} color="fg.muted"
        >
          <span>{focus.length} professores abertos</span>
          <ToolButton onClick={onCloseAll}><X /> Fechar todos</ToolButton>
        </Box>
      )}
      {/* Só cards na grade: um item que ocupa todas as trilhas impede o auto-fit de colapsar
          as vazias, e os cards deixam de preencher a linha. */}
      <Box
        p="14px" display="grid" gap="14px" alignContent="start"
        gridTemplateColumns="repeat(auto-fit, minmax(300px, 1fr))"
        css={{ [STACKED]: { gridTemplateColumns: '1fr' } }}
      >
        {focus.map(alias => (
          <ProfessorCard
            key={alias}
            model={model}
            professor={model.professorByAlias.get(alias)!}
            stats={stats.get(alias)!}
            preview={previewOf(alias)}
            editing={editing}
            original={original}
            selected={selected}
            pins={pins}
            onPick={onPick}
            onClose={onClose}
            onTake={onTake}
          />
        ))}
      </Box>
    </Box>
  );
});
