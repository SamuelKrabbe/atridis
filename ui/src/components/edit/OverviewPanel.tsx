import { memo, type JSX } from 'react';
import { Box, IconButton, chakra } from '@chakra-ui/react';
import { ArrowRight, Undo2 } from 'lucide-react';
import {
  GroupLabel, Note, PanelHead, Sub, ToolButton,
} from '@/components/edit/primitives';
import { FONT_SIZE } from '@/components/edit/style';
import { changedIds } from '@/utils/edit/history';
import type { EditModel } from '@/utils/edit/model';
import type { StatsByProfessor } from '@/utils/edit/stats';

interface OverviewPanelProps {
  model: EditModel;
  /** Of the version on show */
  stats: StatsByProfessor;
  assign: string[];
  original: string[];
  editing: boolean;
  onFocus: (alias: string) => void;
  onTake: (alias: string) => void;
  onRevert: (cls: number) => void;
  onRestoreAll: () => void;
  /** The line under the title */
  sub: string;
  /** Present when the panel sits in the side pane, which it then closes */
  onClose?: () => void;
}

const LINK_PROPS = {
  variant: 'plain', size: 'xs', h: 'auto', px: 0, color: 'brand.fg', fontWeight: '550',
  _hover: { textDecoration: 'underline' },
} as const;

/** The breaches and the edits so far: the home view with no card open, or the side pane from the problem count */
export const OverviewPanel = memo(function OverviewPanel({
  model, stats, assign, original, editing, onFocus, onTake, onRevert, onRestoreAll, sub, onClose,
}: OverviewPanelProps): JSX.Element {
  const breaches = model.professors.flatMap(
    p => stats.get(p.alias)!.problems.map(problem => ({ ...problem, alias: p.alias })),
  );
  const changed = changedIds(assign, original);

  return (
    <>
      <PanelHead title="Problemas e alterações">
        <Sub>{sub}</Sub>
        {onClose && (
          <Box mt="6px">
            <ToolButton onClick={onClose}>Fechar</ToolButton>
          </Box>
        )}
      </PanelHead>

      <GroupLabel label="Problemas" count={breaches.length} />
      {breaches.map(breach => (
        <Box
          key={`${breach.alias}-${breach.key}`} px="14px" py="9px" display="grid" gap="4px"
          fontSize={FONT_SIZE.sm} borderBottom="1px solid" borderColor="border"
        >
          <Box display="flex" gap="7px" alignItems="baseline">
            <chakra.span
              fontSize={FONT_SIZE.xs} px="7px" py="2px" borderRadius="4px" bg="red.subtle" color="red.fg"
              fontWeight="600" fontFamily="mono"
            >
              {breach.code}
            </chakra.span>
            <b>{breach.alias}</b>
            <span>{breach.text}</span>
          </Box>
          {breach.code === 'R3' && editing ? (
            <ToolButton {...LINK_PROPS} justifyContent="flex-start" onClick={() => onTake(breach.alias)}>
              <ArrowRight /> Ver turmas que pode assumir
            </ToolButton>
          ) : (
            <ToolButton {...LINK_PROPS} justifyContent="flex-start" onClick={() => onFocus(breach.alias)}>
              <ArrowRight /> Ver turmas de {breach.alias}
            </ToolButton>
          )}
        </Box>
      ))}
      {!breaches.length && <Note>Nenhuma restrição violada.</Note>}

      {editing && (
        <>
          <GroupLabel label="Alterações em relação à original" count={changed.length} />
          {changed.map(id => {
            const c = model.classes[id];
            return (
              <Box
                key={id} display="grid" gridTemplateColumns="1fr auto" alignItems="center" gap="8px"
                px="14px" py="7px" fontSize={FONT_SIZE.sm} borderBottom="1px solid" borderColor="border"
              >
                <span>
                  <b>{c.label}</b> <chakra.span color="fg.muted">S{c.semester}</chakra.span>
                  {'  '}{original[id]} <chakra.span color="fg.subtle">→</chakra.span> <b>{assign[id]}</b>
                </span>
                <IconButton
                  size="xs" variant="ghost" title={`Voltar esta turma para ${original[id]}`}
                  aria-label={`Desfazer alteração de ${c.label}`} onClick={() => onRevert(id)}
                >
                  <Undo2 />
                </IconButton>
              </Box>
            );
          })}
          {!changed.length && (
            <Note>
              Nenhuma alteração ainda. A original fica intacta: tudo o que mudar aqui pode ser desfeito.
            </Note>
          )}
          {changed.length > 0 && (
            <Box p="14px">
              <ToolButton onClick={onRestoreAll}><Undo2 /> Restaurar original</ToolButton>
            </Box>
          )}
        </>
      )}
    </>
  );
});
