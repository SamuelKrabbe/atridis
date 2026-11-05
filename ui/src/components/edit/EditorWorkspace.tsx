import {
  useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode,
} from 'react';
import { Box } from '@chakra-ui/react';
import { ClassPanel } from '@/components/edit/ClassPanel';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ConsistencyBanner } from '@/components/edit/ConsistencyBanner';
import { EditorTopBar, type EditorView } from '@/components/edit/EditorTopBar';
import { FocusPane, type ScrollRequest } from '@/components/edit/FocusPane';
import { HomePrompt, OverviewPanel } from '@/components/edit/OverviewPanel';
import { PaneResizer } from '@/components/edit/PaneResizer';
import { ProfessorList } from '@/components/edit/ProfessorList';
import { ReoptimizeDialog } from '@/components/edit/ReoptimizeDialog';
import { GUTTER, MOTION, MOTION_MS, SPLIT, STACKED } from '@/components/edit/style';
import { TakePanel } from '@/components/edit/TakePanel';
import { toaster } from '@/components/ui/toaster-instance';
import { useEditorHistory } from '@/hooks/useEditorHistory';
import { useEditorShortcuts } from '@/hooks/useEditorShortcuts';
import { PANE_LIMITS, usePaneWidths } from '@/hooks/usePaneWidths';
import { useReoptimization } from '@/hooks/useReoptimization';
import type { SnackbarMessage } from '@/hooks/useSnackbar';
import { useStableCallback } from '@/hooks/useStableCallback';
import { describeException } from '@/utils/apiError';
import type { Discrepancy } from '@/utils/edit/consistency';
import { countLabel } from '@/utils/edit/format';
import { changedIds, type Move } from '@/utils/edit/history';
import type { EditModel } from '@/utils/edit/model';
import type { ProfessorFilter } from '@/utils/edit/search';
import { solutionCsv } from '@/utils/edit/solution';
import type { SolveSnapshot } from '@/utils/edit/snapshot';
import { allStats, objectives, totalProblems } from '@/utils/edit/stats';
import type { ErrorLocation } from '@/utils/errorLocation';
import { downloadText, timestamp } from '@/utils/solverResult';

/**
 * How long the pointer must rest on a candidate before its move is previewed.
 * Sweeping across the list, or scrolling it under a still pointer, would
 * otherwise recompute and repaint the cards for every row passed.
 */
const PREVIEW_DELAY_MS = 90;

/** What the side pane shows; 'none' closes it. 'overview' needs an open card: without one, the home view holds it. */
type Panel = 'none' | 'overview' | 'class' | 'take';

// Static: Emotion inserts a new rule for every distinct value, restyling the page on each open and close.
const WORKSPACE_GRID = {
  [SPLIT]: {
    overflow: 'hidden',
    // Five tracks open or closed: grid tracks only interpolate between lists of one length.
    gridTemplateColumns: `var(--left) ${GUTTER}px minmax(0, 1fr) var(--right-gutter) var(--right)`,
    // Only while opening or closing, so a dragged gutter follows the pointer.
    '&[data-slide=in]': { transition: `grid-template-columns ${MOTION.enter}` },
    '&[data-slide=out]': { transition: `grid-template-columns ${MOTION.exit}` },
  },
} as const;
const SIDE_PANE = {
  [STACKED]: {
    display: 'block', overflow: 'visible', borderTop: '1px solid var(--chakra-colors-border)',
    '&[data-empty]': { display: 'none' },
  },
} as const;
const SIDE_CONTENT = { [STACKED]: { width: 'auto', height: 'auto', overflow: 'visible' } } as const;

/** What the side pane holds, once the state behind `Panel` is resolved */
type SideView = { kind: 'class'; cls: number } | { kind: 'take'; alias: string } | { kind: 'overview' };

/** Remount key of a side view, so a new subject fades in instead of swapping in place */
function sideKey(view: SideView): string {
  if (view.kind === 'class') return `class-${view.cls}`;
  return view.kind === 'take' ? `take-${view.alias}` : 'overview';
}

interface WorkspaceProps {
  model: EditModel;
  original: string[];
  jobId: string;
  snapshot: SolveSnapshot;
  /** Where the editor's reading of `original` departs from the solver's reports */
  discrepancies: Discrepancy[];
  notify: (message: SnackbarMessage) => void;
  onClose: () => void;
  onGoTo: (location: ErrorLocation) => void;
}

/**
 * Every piece of the editor's state, and the three-pane layout. The panes are
 * memoized and every handler handed to them is stable, so a hovered move
 * re-renders only the top bar and the cards it touches; keep it that way when
 * adding a prop, or the editor lags on slow machines.
 */
export function EditorWorkspace({
  model, original, jobId, snapshot, discrepancies, notify, onClose, onGoTo,
}: WorkspaceProps): JSX.Element {
  const [acknowledged, setAcknowledged] = useState<boolean>(false);
  useEffect(() => {
    if (discrepancies.length) {
      console.error('Editor and optimizer disagree on this solution:', discrepancies);
    }
  }, [discrepancies]);

  const {
    history, commit, undo, redo, revert, restoreAll, acceptProposal, togglePin,
  } = useEditorHistory(model, original, jobId, notify);

  const [view, setView] = useState<EditorView>('edit');
  const editing = view === 'edit';
  const originalStats = useMemo(() => allStats(model, original), [model, original]);
  const originalObjectives = useMemo(() => objectives(model, originalStats), [model, originalStats]);
  // Each assignment's figures reuse the last one's, so only the professors a move touched get new
  // objects and the memoized rows and cards of everyone else skip the render.
  const [lastEdit, setLastEdit] = useState(() => ({
    assign: history.assign, stats: allStats(model, history.assign, originalStats),
  }));
  let editStats = lastEdit.stats;
  if (lastEdit.assign !== history.assign) {
    editStats = allStats(model, history.assign, lastEdit.stats);
    setLastEdit({ assign: history.assign, stats: editStats });
  }
  const editObjectives = useMemo(() => objectives(model, editStats), [model, editStats]);
  const shownAssign = editing ? history.assign : original;
  const shownStats = editing ? editStats : originalStats;

  const [focus, setFocus] = useState<string[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>('none');
  const [takeFor, setTakeFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProfessorFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [hover, setHover] = useState<Move | null>(null);
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(null);

  const hoverTimer = useRef<number | undefined>(undefined);
  const workspace = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLDivElement>(null);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const previewMove = useStableCallback((next: Move | null): void => {
    window.clearTimeout(hoverTimer.current);
    // Leaving waits too, so gliding from one candidate to the next swaps the preview in one render.
    hoverTimer.current = window.setTimeout(() => setHover(next), PREVIEW_DELAY_MS);
  });
  const clearPreview = (): void => {
    window.clearTimeout(hoverTimer.current);
    setHover(null);
  };

  // The preview renders at low priority, so a click or a scroll never waits for it.
  const shownHover = useDeferredValue(hover);
  const preview = useMemo(() => {
    if (!shownHover || !editing) return null;
    const assign = history.assign.slice();
    assign[shownHover.cls] = shownHover.to;
    const stats = allStats(model, assign, editStats);
    return { stats, objectives: objectives(model, stats) };
  }, [shownHover, editing, history.assign, model, editStats]);

  const reoptimization = useReoptimization(model, snapshot);

  const requestScroll = (alias: string): void => setScrollRequest(previous => ({
    alias, serial: (previous?.serial ?? 0) + 1,
  }));
  const openFirst = (alias: string): void => setFocus(open => (
    open.includes(alias) ? open : [alias, ...open]
  ));

  // A candidate removed under the pointer fires no mouseleave, so whatever swaps the panel drops the preview.
  const closeSupport = useStableCallback((): void => {
    // The closed pane turns inert, which would drop focus to <body>.
    if (aside.current?.contains(document.activeElement)) {
      const chip = workspace.current?.querySelector<HTMLElement>('[data-card] button[aria-pressed="true"]');
      (chip ?? workspace.current?.closest<HTMLElement>('[role="dialog"]'))?.focus();
    }
    clearPreview();
    setPanel('none');
    setSelected(null);
  });
  // With no card open the home view already shows the overview, and a side copy would double it.
  const showOverview = useStableCallback((): void => {
    clearPreview();
    setPanel(focus.length ? 'overview' : 'none');
    setSelected(null);
  });

  const move = useStableCallback(({ cls, from, to }: Move): void => {
    const c = model.classes[cls];
    clearPreview();
    // Both ends of the move stay in view.
    setFocus(open => [from, to, ...open.filter(alias => alias !== from && alias !== to)]);
    commit({ label: `${c.label} (S${c.semester}): ${from} → ${to}`, changes: [{ cls, from, to }] });
  });

  const switchView = useStableCallback((next: EditorView): void => {
    setView(next);
    clearPreview();
    // The take panel exists only in Editada; left open, it would come back on the return trip.
    if (next !== 'edit' && panel === 'take') setPanel('none');
  });

  const pickClass = useStableCallback((cls: number): void => {
    clearPreview();
    setSelected(cls);
    setPanel('class');
    openFirst(shownAssign[cls]);
  });
  const focusProfessor = useStableCallback((alias: string): void => {
    if (focus.includes(alias)) {
      requestScroll(alias);
      return;
    }
    setFocus([alias]);
    if (panel === 'take') {
      clearPreview();
      setPanel('none');
    }
  });
  const addProfessor = useStableCallback((alias: string): void => {
    if (!focus.includes(alias)) setFocus(open => [...open, alias]);
    requestScroll(alias);
  });
  const takeOver = useStableCallback((alias: string): void => {
    clearPreview();
    setTakeFor(alias);
    setPanel('take');
    openFirst(alias);
  });
  // Back home, an overview left in the side pane would pop out again with the next card.
  const closeCard = useStableCallback((alias: string): void => {
    const rest = focus.filter(a => a !== alias);
    setFocus(rest);
    if (!rest.length && panel === 'overview') setPanel('none');
  });
  const closeAllCards = useStableCallback((): void => {
    setFocus([]);
    if (panel === 'overview') setPanel('none');
  });

  const [confirmExport, setConfirmExport] = useState<boolean>(false);
  const download = (): void => {
    setConfirmExport(false);
    const name = editing ? 'edited' : 'original';
    try {
      downloadText(
        solutionCsv(model, shownAssign), `solution_${name}_${timestamp()}.csv`, 'text/csv;charset=utf-8;',
      );
    } catch (error: unknown) {
      toaster.create({
        title: 'Não foi possível exportar o CSV',
        description: describeException(error),
        type: 'error', duration: 6000, closable: true,
      });
    }
  };
  const exportCsv = useStableCallback((): void => {
    if (editing && totalProblems(editStats) > 0) setConfirmExport(true);
    else download();
  });

  const accept = useStableCallback((changes: Move[]): void => {
    acceptProposal(changes);
    reoptimization.dismiss();
    setFocus(open => [...new Set([...changes.flatMap(c => [c.from, c.to]), ...open])]);
  });

  const leaveFor = useStableCallback((location: ErrorLocation): void => {
    onClose();
    onGoTo(location);
  });

  useEditorShortcuts({
    enabled: reoptimization.state.phase === 'idle' && !confirmExport,
    undo: () => { if (editing) undo(); },
    redo: () => { if (editing) redo(); },
    escape: () => { if (panel !== 'none') closeSupport(); },
  });

  const { widths, resize, reset } = usePaneWidths();
  const resizeLeft = useStableCallback((px: number) => resize('left', px));
  const resizeRight = useStableCallback((px: number) => resize('right', px));
  const resetLeft = useStableCallback(() => reset('left'));
  const resetRight = useStableCallback(() => reset('right'));

  const pinned = useMemo(() => new Set(history.pins), [history.pins]);
  const current = useMemo(
    () => ({ stats: editStats, objectives: editObjectives }),
    [editStats, editObjectives],
  );
  const reoptimize = useStableCallback(() => reoptimization.start(history.assign, pinned));

  let side: SideView | null = null;
  if (panel === 'class' && selected !== null) side = { kind: 'class', cls: selected };
  else if (panel === 'take' && takeFor && editing) side = { kind: 'take', alias: takeFor };
  else if (panel === 'overview' && focus.length) side = { kind: 'overview' };
  const sideOpen = side !== null;

  // A closing pane slides out with its last content, so that content outlives the state that chose it.
  const [lastSide, setLastSide] = useState<SideView | null>(side);
  if (side && sideKey(side) !== (lastSide && sideKey(lastSide))) setLastSide(side);
  const [wasOpen, setWasOpen] = useState<boolean>(sideOpen);
  const [sliding, setSliding] = useState<boolean>(false);
  if (wasOpen !== sideOpen) {
    setWasOpen(sideOpen);
    setSliding(true);
  }
  useEffect(() => {
    if (!sliding) return;
    const timer = window.setTimeout(() => setSliding(false), MOTION_MS + 50);
    return () => window.clearTimeout(timer);
  }, [sliding, wasOpen]);
  const shownSide = side ?? (sliding ? lastSide : null);

  let support: ReactNode = null;
  if (shownSide?.kind === 'class') {
    support = (
      <ClassPanel
        model={model} cls={shownSide.cls} assign={shownAssign} stats={shownStats} original={original}
        editing={editing} pinned={pinned.has(shownSide.cls)}
        onPin={togglePin} onRevert={revert} onClose={closeSupport}
        onPreview={previewMove} onMove={move}
      />
    );
  } else if (shownSide?.kind === 'take') {
    support = (
      <TakePanel
        model={model} alias={shownSide.alias} assign={history.assign} stats={editStats}
        onClose={closeSupport} onPreview={previewMove} onMove={move}
      />
    );
  } else if (shownSide?.kind === 'overview') {
    support = (
      <OverviewPanel
        model={model} stats={shownStats} assign={shownAssign} original={original} editing={editing}
        sub="Clique numa turma para ver quem pode assumi-la, com o efeito de cada troca."
        onFocus={focusProfessor} onTake={takeOver} onRevert={revert} onRestoreAll={restoreAll}
        onClose={closeSupport}
      />
    );
  }

  const homeHasNews = totalProblems(shownStats) > 0
    || (editing && changedIds(shownAssign, original).length > 0);

  const warn = discrepancies.length > 0 && !acknowledged;
  return (
    <Box
      gridRow="1 / -1" minH={0} display="grid" animation="edit-fade-in 160ms ease-out"
      gridTemplateRows={warn ? 'auto auto minmax(0, 1fr)' : 'auto minmax(0, 1fr)'}
    >
      {warn && (
        <ConsistencyBanner
          discrepancies={discrepancies} onAcknowledge={() => setAcknowledged(true)}
        />
      )}
      <EditorTopBar
        view={view} onView={switchView} changes={changedIds(history.assign, original).length}
        canUndo={history.past.length > 0} canRedo={history.future.length > 0}
        onUndo={undo} onRedo={redo} pins={history.pins.length}
        canReoptimize={editing && history.pins.length > 0 && reoptimization.state.phase === 'idle'}
        onReoptimize={reoptimize}
        onExport={exportCsv} onClose={onClose}
        objectives={editing ? editObjectives : originalObjectives} original={originalObjectives}
        preview={preview?.objectives ?? null} problems={totalProblems(shownStats)}
        onProblems={showOverview}
      />
      <Box
        ref={workspace} minH={0} display="grid" gridTemplateColumns="1fr" overflow="auto"
        style={{
          '--left': `${widths.left}px`,
          '--right-gutter': sideOpen ? `${GUTTER}px` : '0px',
          '--right': sideOpen ? `${widths.right}px` : '0px',
          '--side-width': `${widths.right}px`,
        } as CSSProperties}
        data-slide={sliding ? (sideOpen ? 'in' : 'out') : undefined}
        css={WORKSPACE_GRID}
      >
        <ProfessorList
          model={model} stats={shownStats} assign={shownAssign} original={original} editing={editing}
          focus={focus} filter={filter} query={query} onFilter={setFilter} onQuery={setQuery}
          onFocus={focusProfessor} onAdd={addProfessor} onPickClass={pickClass}
        />
        <PaneResizer
          side="left" width={widths.left} min={PANE_LIMITS.left[0]} max={PANE_LIMITS.left[1]}
          onResize={resizeLeft} onReset={resetLeft}
          label="Redimensionar lista de professores"
        />
        {focus.length ? (
          <FocusPane
            model={model} focus={focus} stats={shownStats} preview={preview?.stats ?? null}
            editing={editing} original={original} selected={selected} pins={pinned}
            scrollRequest={scrollRequest} onPick={pickClass}
            onClose={closeCard} onCloseAll={closeAllCards} onTake={takeOver}
          />
        ) : (
          <Box
            as="section" aria-label="Visão geral" minH={0} overflow="auto"
            css={{ [STACKED]: { overflow: 'visible' } }}
          >
            {homeHasNews ? (
              <Box
                maxW="720px" mx="auto" my="14px" bg="bg.panel" border="1px solid" borderColor="border"
                borderRadius="lg" overflow="clip" animation="edit-fade-in 140ms ease-out"
                css={{ [STACKED]: { my: 0, borderRadius: 0, borderInline: 'none' } }}
              >
                <OverviewPanel
                  model={model} stats={shownStats} assign={shownAssign} original={original} editing={editing}
                  sub="Escolha um professor na lista, ou busque uma turma. Use + para comparar lado a lado."
                  onFocus={focusProfessor} onTake={takeOver} onRevert={revert} onRestoreAll={restoreAll}
                  omitEmpty
                />
              </Box>
            ) : (
              <HomePrompt />
            )}
          </Box>
        )}
        {/* Kept mounted while closed, at zero width, so the pane can slide; inert keeps it out of reach. */}
        <Box display="contents" inert={!sideOpen}>
          <PaneResizer
            side="right" width={widths.right} min={PANE_LIMITS.right[0]} max={PANE_LIMITS.right[1]}
            onResize={resizeRight} onReset={resetRight}
            label="Redimensionar painel de apoio"
          />
          <Box
            ref={aside} as="aside" aria-label="Painel de apoio" bg="bg.panel" minH={0} overflow="hidden"
            display="flex" justifyContent="flex-end" data-empty={sideOpen ? undefined : ''} css={SIDE_PANE}
          >
            {/* At full width from the first frame and pinned right, so the opening track uncovers it from
                the edge instead of reflowing it every frame. */}
            <Box flexShrink={0} w="var(--side-width)" h="100%" overflow="auto" css={SIDE_CONTENT}>
              {shownSide && (
                <Box key={sideKey(shownSide)} animation="edit-fade-in 140ms ease-out">{support}</Box>
              )}
            </Box>
          </Box>
        </Box>
      </Box>
      <ReoptimizeDialog
        model={model} reoptimization={reoptimization} assign={history.assign} pins={pinned}
        current={current} onAccept={accept}
        onUnpin={togglePin} onGoTo={leaveFor}
      />
      <ConfirmDialog
        open={confirmExport} title="Exportar uma solução com violações?"
        confirmLabel="Exportar mesmo assim" cancelLabel="Voltar à edição"
        onConfirm={download} onCancel={() => setConfirmExport(false)}
      >
        A solução editada viola {countLabel(totalProblems(editStats), 'restrição', 'restrições')} (R3–R7).
        A avaliação recusa o CSV exportado enquanto essas violações existirem. Veja a lista em Problemas e alterações.
      </ConfirmDialog>
    </Box>
  );
}
