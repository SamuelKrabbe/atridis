import { memo, type JSX } from 'react';
import { Box, Icon, IconButton, Text, chakra } from '@chakra-ui/react';
import { ArrowRight, MousePointerClick, Undo2 } from 'lucide-react';
import {
  GroupLabel, Note, PanelHead, Sub, ToolButton,
} from '@/components/edit/primitives';
import { FONT_SIZE, STACKED } from '@/components/edit/style';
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
  /** Leaves out a group with nothing in it */
  omitEmpty?: boolean;
}

const LINK_PROPS = {
  variant: 'plain', size: 'xs', h: 'auto', px: 0, color: 'brand.fg', fontWeight: '550',
  _hover: { textDecoration: 'underline' },
} as const;

/** The breaches and the edits so far: the home view with no card open, or the side pane from the problem count */
export const OverviewPanel = memo(function OverviewPanel({
  model, stats, assign, original, editing, onFocus, onTake, onRevert, onRestoreAll, sub, onClose,
  omitEmpty = false,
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

      {(breaches.length > 0 || !omitEmpty) && <GroupLabel label="Problemas" count={breaches.length} />}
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
      {!breaches.length && !omitEmpty && <Note>Nenhuma restrição violada.</Note>}

      {editing && (changed.length > 0 || !omitEmpty) && (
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

/** The home view while there is nothing to report: where to start */
export function HomePrompt(): JSX.Element {
  return (
    <Box
      display="grid" justifyItems="center" gap="6px" textAlign="center" px="24px" pt="18vh" pb="24px"
      color="fg.muted" fontSize={FONT_SIZE.sm} lineHeight="1.5" animation="edit-fade-in 140ms ease-out"
      css={{ [STACKED]: { pt: '32px' } }}
    >
      <Icon as={MousePointerClick} boxSize={6} color="fg.subtle" mb="4px" />
      <Text fontSize="md" fontWeight="600" color="fg">Escolha um professor na lista</Text>
      <Text>Ou busque uma turma. Use + para comparar professores lado a lado.</Text>
      <Text color="fg.subtle">Problemas e alterações aparecem aqui quando houver.</Text>
    </Box>
  );
}
