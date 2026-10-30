import { memo, useEffect, useRef, type JSX } from 'react';
import { Box, Text } from '@chakra-ui/react';
import { X } from 'lucide-react';
import { ProfessorCard } from '@/components/edit/ProfessorCard';
import { ToolButton } from '@/components/edit/primitives';
import { FONT_SIZE, STACKED } from '@/components/edit/style';
import type { EditModel } from '@/utils/edit/model';
import type { StatsByProfessor } from '@/utils/edit/stats';

/** Asks the pane to bring a card into view */
export interface ScrollRequest {
  alias: string;
  /** Counts up per request, so asking for the same card again still scrolls to it */
  serial: number;
}

interface FocusPaneProps {
  model: EditModel;
  /** Aliases of the open cards, newest context first */
  focus: string[];
  stats: StatsByProfessor;
  preview: StatsByProfessor | null;
  /** The version is Editada */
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

/** The cards of the professors being worked on, side by side as far as the width allows */
export const FocusPane = memo(function FocusPane({
  model, focus, stats, preview, editing, original, selected, pins, scrollRequest,
  onPick, onClose, onCloseAll, onTake,
}: FocusPaneProps): JSX.Element {
  const pane = useRef<HTMLDivElement>(null);
  // A professor the hovered move leaves alone keeps the same object, and gets no preview, so its card skips the render.
  const previewOf = (alias: string) => {
    const next = preview?.get(alias);
    return next && next !== stats.get(alias) ? next : null;
  };

  // Past one row of cards, the one asked for can sit below the fold.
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
      {!focus.length && (
        <Text py="62px" px="38px" textAlign="center" color="fg.muted">
          Escolha um professor na lista, ou busque uma turma.<br />
          Use + para comparar lado a lado.
        </Text>
      )}
      {focus.length > 1 && (
        <Box
          display="flex" alignItems="center" justifyContent="space-between"
          gap="8px" px="14px" pt="14px" fontSize={FONT_SIZE.sm} color="fg.muted"
        >
          <span>{focus.length} professores abertos</span>
          <ToolButton onClick={onCloseAll}><X /> Fechar todos</ToolButton>
        </Box>
      )}
      {/* Only cards in the grid: an item spanning every track keeps auto-fit
          from collapsing the empty ones, and the cards stop filling the row. */}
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
