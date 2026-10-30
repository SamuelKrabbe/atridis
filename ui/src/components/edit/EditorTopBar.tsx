import type { JSX } from 'react';
import { Box, Heading, IconButton, chakra } from '@chakra-ui/react';
import { AlertTriangle, Check, ChevronRight, Download, Redo2, RefreshCw, Undo2, X } from 'lucide-react';
import { ToolButton } from '@/components/edit/primitives';
import { FOCUS_RING, FONT_SIZE } from '@/components/edit/style';
import { countLabel, fmt } from '@/utils/edit/format';
import { ROUNDING, differs, objectiveDelta, type Objectives } from '@/utils/edit/stats';

export type EditorView = 'original' | 'edit';

interface ObjectiveProps {
  label: string;
  /** The version on show, the original, and the hovered move; null where there is none */
  value: number | null;
  original: number | null;
  preview: number | null;
  /** Which direction is the improvement */
  better: 'up' | 'down';
  digits: number;
  /** Compare with the original: only the edited version has something to compare */
  showDelta: boolean;
}

/**
 * One objective: its figure, how far it has moved from the original, and where a
 * hovered move would take it. Both the delta and the preview appear only when
 * they would read differently at the figure's own rounding.
 */
function Objective({
  label, value, original, preview, better, digits, showDelta,
}: ObjectiveProps): JSX.Element {
  const change = showDelta ? objectiveDelta(value, original, digits, better) : null;
  const moved = preview !== null && differs(preview, value, digits);
  return (
    <Box as="span" display="inline-flex" gap="6px" alignItems="baseline" title={`Original: ${fmt(original, digits)}`}>
      <chakra.span color="fg.muted">{label}</chakra.span>
      <chakra.span fontWeight="650">{fmt(value, digits)}</chakra.span>
      {change && (
        <chakra.span fontSize={FONT_SIZE.xs} fontWeight="600" color={change.improved ? 'green.fg' : 'red.fg'}>
          {change.text}
        </chakra.span>
      )}
      {moved && <chakra.span color="blue.fg" fontWeight="650">→ {fmt(preview, digits)}</chakra.span>}
    </Box>
  );
}

interface EditorTopBarProps {
  view: EditorView;
  onView: (view: EditorView) => void;
  changes: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  pins: number;
  /** A reoptimization is possible: something is pinned, and the Editada version is on show */
  canReoptimize: boolean;
  onReoptimize: () => void;
  onExport: () => void;
  onClose: () => void;
  /** Of the version on show; `original` is the solver's own */
  objectives: Objectives;
  original: Objectives;
  preview: Objectives | null;
  problems: number;
  onProblems: () => void;
}

/** Title, version switch, undo and redo, the two actions, and the four objectives with the problem count */
export function EditorTopBar({
  view, onView, changes, canUndo, canRedo, onUndo, onRedo, pins, canReoptimize, onReoptimize,
  onExport, onClose, objectives, original, preview, problems, onProblems,
}: EditorTopBarProps): JSX.Element {
  const editing = view === 'edit';
  const objective = (
    label: string, key: keyof Objectives, better: 'up' | 'down', digits: number,
  ): JSX.Element => (
    <Objective
      label={label} value={objectives[key]} original={original[key]}
      preview={preview ? preview[key] : null} better={better} digits={digits} showDelta={editing}
    />
  );

  return (
    <Box
      as="header" bg="bg.panel" borderBottom="1px solid" borderColor="border" display="grid" gap="6px"
      py="8px" pl="max(16px, env(safe-area-inset-left, 0px))" pr="max(16px, env(safe-area-inset-right, 0px))"
    >
      <Box display="flex" alignItems="center" gap="12px" flexWrap="wrap">
        <IconButton
          size="sm" variant="ghost" title="Sair da edição (o rascunho fica salvo)"
          aria-label="Sair da edição" onClick={onClose}
        >
          <X />
        </IconButton>
        <Heading as="h1" fontSize={FONT_SIZE.lg} fontWeight="650" letterSpacing="-0.01em">Editar solução</Heading>
        <Box
          display="inline-flex" border="1px solid" borderColor="border" borderRadius="6px"
          overflow="hidden" fontSize={FONT_SIZE.sm} role="group" aria-label="Versão"
        >
          {([['original', 'Original'], ['edit', `Editada${changes ? ` · ${changes}` : ''}`]] as const).map(
            ([value, label]) => (
              <chakra.button
                key={value} type="button" px="11px" py="5px" aria-pressed={view === value}
                color={view === value ? 'fg' : 'fg.muted'}
                bg={view === value ? 'blue.subtle' : undefined}
                fontWeight={view === value ? '600' : undefined}
                _focusVisible={FOCUS_RING} onClick={() => onView(value)}
              >
                {label}
              </chakra.button>
            ),
          )}
        </Box>
        <IconButton
          size="sm" variant="ghost" title="Desfazer (Ctrl+Z)" aria-label="Desfazer"
          disabled={!editing || !canUndo} onClick={onUndo}
        >
          <Undo2 />
        </IconButton>
        <IconButton
          size="sm" variant="ghost" title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer"
          disabled={!editing || !canRedo} onClick={onRedo}
        >
          <Redo2 />
        </IconButton>
        <Box flex={1} />
        <ToolButton
          disabled={!canReoptimize} onClick={onReoptimize}
          title={pins || !editing ? undefined : 'Altere ou fixe turmas para reotimizar o resto.'}
        >
          <RefreshCw /> Reotimizar o resto{pins ? ` (${countLabel(pins, 'fixada', 'fixadas')})` : ''}
        </ToolButton>
        <ToolButton colorPalette="blue" variant="solid" onClick={onExport}>
          <Download /> Exportar CSV
        </ToolButton>
      </Box>
      <Box display="flex" alignItems="baseline" gap="22px" flexWrap="wrap" fontSize={FONT_SIZE.sm}>
        {objective('Satisfação', 'wMean', 'up', ROUNDING.decimals)}
        {objective('Equilíbrio da satisfação', 'wMin', 'up', ROUNDING.decimals)}
        {objective('Fragmentação', 'nMean', 'down', ROUNDING.decimals)}
        {objective('Fragmentação máxima', 'nMax', 'down', ROUNDING.integerDecimals)}
        <Box flex={1} />
        <chakra.button
          type="button" display="inline-flex" alignItems="center" gap="5px" fontWeight="600"
          px="10px" py="4px" borderRadius="full" border="1px solid"
          borderColor={problems ? 'red.muted' : 'green.muted'} bg={problems ? 'red.subtle' : 'green.subtle'}
          color={problems ? 'red.fg' : 'green.fg'} transition="border-color 120ms ease, filter 120ms ease"
          _hover={{ borderColor: problems ? 'red.solid' : 'green.solid', filter: 'brightness(0.97)' }}
          _focusVisible={FOCUS_RING} title="Ver problemas e alterações" onClick={onProblems}
        >
          {problems ? <AlertTriangle size={15} aria-hidden /> : <Check size={15} aria-hidden />}
          {problems ? countLabel(problems, 'problema', 'problemas') : 'Sem problemas'}
          <ChevronRight size={14} aria-hidden />
        </chakra.button>
      </Box>
    </Box>
  );
}
