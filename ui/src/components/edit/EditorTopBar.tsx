import { useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { Box, Heading, IconButton, chakra } from '@chakra-ui/react';
import { AlertTriangle, Check, ChevronRight, Redo2, RefreshCw, Undo2, X } from 'lucide-react';
import { ToolButton } from '@/components/edit/primitives';
import { FOCUS_RING, FONT_SIZE, MOTION } from '@/components/edit/style';
import { countLabel, fmt } from '@/utils/edit/format';
import { OBJECTIVES, differs, objectiveDelta, type Objectives } from '@/utils/edit/stats';
import { EDITOR_TABS, tabIds, type EditorTab } from '@/utils/edit/tabs';

/** Abas Edição/Resultados com cara de botão segmentado, o realce deslizando até a escolhida */
function TabSwitch({ tab, idBase, onTab, onPrefetch }: {
  tab: EditorTab;
  idBase: string;
  onTab: (tab: EditorTab) => void;
  onPrefetch: (tab: EditorTab) => void;
}): JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  const index = EDITOR_TABS.findIndex(option => option.value === tab);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const tabs = Array.from(list.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    const from = Math.max(0, tabs.indexOf(event.target as HTMLElement));
    const last = EDITOR_TABS.length - 1;
    const next = {
      ArrowLeft: from === 0 ? last : from - 1,
      ArrowRight: from === last ? 0 : from + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onTab(EDITOR_TABS[next].value);
    tabs[next]?.focus();
  };

  return (
    <Box
      ref={list} role="tablist" aria-label="Tela do editor" position="relative" display="inline-grid"
      gridTemplateColumns={`repeat(${EDITOR_TABS.length}, 1fr)`} h="30px" border="1px solid" borderColor="border"
      borderRadius="full" overflow="hidden" fontSize={FONT_SIZE.sm} onKeyDown={onKeyDown}
    >
      <Box
        aria-hidden position="absolute" insetY={0} left={0} w={`${100 / EDITOR_TABS.length}%`}
        bg="brand.subtle" pointerEvents="none" transform={`translateX(${index * 100}%)`}
        transition={`transform ${MOTION.move}`}
      />
      {EDITOR_TABS.map(({ value, label }) => {
        const ids = tabIds(idBase, value);
        const selected = value === tab;
        return (
          <chakra.button
            key={value} type="button" role="tab" id={ids.tab} aria-controls={ids.panel}
            aria-selected={selected} tabIndex={selected ? 0 : -1} position="relative" px="14px"
            whiteSpace="nowrap" color={selected ? 'fg' : 'fg.muted'} fontWeight={selected ? '600' : undefined}
            transition={`color ${MOTION.move}`} _hover={{ color: 'fg' }}
            _focusVisible={{ ...FOCUS_RING, outlineOffset: '-2px', borderRadius: 'full' }} onClick={() => onTab(value)}
            onPointerEnter={() => onPrefetch(value)}
          >
            {label}
          </chakra.button>
        );
      })}
    </Box>
  );
}

interface ObjectiveProps {
  label: string;
  /** Valor na solução editada, na original e com a troca em hover; `null` se não há */
  value: number | null;
  original: number | null;
  preview: number | null;
  /** Sentido em que o objetivo melhora */
  better: 'up' | 'down';
  digits: number;
}

/**
 * Um objetivo: o valor, a variação desde a original e o valor com a troca em hover. A
 * variação e a pré-visualização só aparecem se mudam o valor arredondado.
 */
function Objective({
  label, value, original, preview, better, digits,
}: ObjectiveProps): JSX.Element {
  const change = objectiveDelta(value, original, digits, better);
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
      {moved && <chakra.span color="brand.fg" fontWeight="650">→ {fmt(preview, digits)}</chakra.span>}
    </Box>
  );
}

interface EditorTopBarProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  pins: number;
  /** `true` se há turma fixada e nenhuma reotimização em curso */
  canReoptimize: boolean;
  onReoptimize: () => void;
  tab: EditorTab;
  onTab: (tab: EditorTab) => void;
  /** O ponteiro chegou a uma aba; dá para adiantar o que ela vai pedir */
  onPrefetch: (tab: EditorTab) => void;
  /** Prefixo dos ids das abas e dos painéis */
  tabIdBase: string;
  exportMenu: ReactNode;
  onClose: () => void;
  /** Da solução editada; `original` é a do otimizador */
  objectives: Objectives;
  original: Objectives;
  preview: Objectives | null;
  problems: number;
  onProblems: () => void;
}

/** Barra do topo: desfazer/refazer, as abas, as ações, os quatro objetivos e os problemas */
export function EditorTopBar({
  canUndo, canRedo, onUndo, onRedo, pins, canReoptimize, onReoptimize,
  tab, onTab, onPrefetch, tabIdBase, exportMenu, onClose, objectives, original, preview, problems, onProblems,
}: EditorTopBarProps): JSX.Element {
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
        <TabSwitch tab={tab} idBase={tabIdBase} onTab={onTab} onPrefetch={onPrefetch} />
        <IconButton
          size="sm" variant="ghost" title="Desfazer (Ctrl+Z)" aria-label="Desfazer"
          disabled={!canUndo} onClick={onUndo}
        >
          <Undo2 />
        </IconButton>
        <IconButton
          size="sm" variant="ghost" title="Refazer (Ctrl+Shift+Z ou Ctrl+Y)" aria-label="Refazer"
          disabled={!canRedo} onClick={onRedo}
        >
          <Redo2 />
        </IconButton>
        <Box flex={1} />
        <ToolButton
          disabled={!canReoptimize} onClick={onReoptimize}
          title={pins ? undefined : 'Altere ou fixe turmas para reotimizar o resto.'}
        >
          <RefreshCw /> Reotimizar o resto{pins ? ` (${countLabel(pins, 'fixada', 'fixadas')})` : ''}
        </ToolButton>
        {exportMenu}
      </Box>
      <Box display="flex" alignItems="baseline" gap="22px" flexWrap="wrap" fontSize={FONT_SIZE.sm}>
        {OBJECTIVES.map(({ key, label, better, digits }) => (
          <Objective
            key={key} label={label} value={objectives[key]} original={original[key]}
            preview={preview ? preview[key] : null} better={better} digits={digits}
          />
        ))}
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
