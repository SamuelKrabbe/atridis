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
}

const LINK_PROPS = {
  variant: 'plain', size: 'xs', h: 'auto', px: 0, color: 'blue.fg', fontWeight: '550',
  _hover: { textDecoration: 'underline' },
} as const;

/** What the support panel shows when no class or take-over is open: the breaches, and the edits so far */
export const OverviewPanel = memo(function OverviewPanel({
  model, stats, assign, original, editing, onFocus, onTake, onRevert, onRestoreAll,
}: OverviewPanelProps): JSX.Element {
  const breaches = model.professors.flatMap(
    p => stats.get(p.alias)!.problems.map(problem => ({ ...problem, alias: p.alias })),
  );
  const changed = changedIds(assign, original);

  return (
    <>
      <PanelHead title="Problemas e alterações">
        <Sub>Clique numa turma para ver quem pode assumi-la, com o efeito de cada troca.</Sub>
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
