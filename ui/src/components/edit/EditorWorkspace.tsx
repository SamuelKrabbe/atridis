import {
  useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode,
} from 'react';
import { Box } from '@chakra-ui/react';
import { ClassPanel } from '@/components/edit/ClassPanel';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ConsistencyBanner } from '@/components/edit/ConsistencyBanner';
import { EditorTopBar, type EditorView } from '@/components/edit/EditorTopBar';
import { FocusPane, type ScrollRequest } from '@/components/edit/FocusPane';
import { OverviewPanel } from '@/components/edit/OverviewPanel';
import { PaneResizer } from '@/components/edit/PaneResizer';
import { ProfessorList } from '@/components/edit/ProfessorList';
import { ReoptimizeDialog } from '@/components/edit/ReoptimizeDialog';
import { SPLIT, STACKED, GUTTER } from '@/components/edit/style';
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
import { openingView, type ProfessorFilter } from '@/utils/edit/search';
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

type Panel = 'overview' | 'class' | 'take';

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

  const [opening] = useState(() => openingView(model, editStats));
  const [focus, setFocus] = useState<string[]>(opening.focus);
  const [selected, setSelected] = useState<number | null>(opening.selected);
  const [panel, setPanel] = useState<Panel>(opening.selected === null ? 'overview' : 'class');
  const [takeFor, setTakeFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProfessorFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [hover, setHover] = useState<Move | null>(null);
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(null);

  const hoverTimer = useRef<number | undefined>(undefined);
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
  const toOverview = useStableCallback((): void => {
    clearPreview();
    setPanel('overview');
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
    if (next !== 'edit' && panel === 'take') setPanel('overview');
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
      setPanel('overview');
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
  const closeCard = useStableCallback((alias: string): void => setFocus(open => open.filter(a => a !== alias)));
  const closeAllCards = useStableCallback((): void => setFocus([]));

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
    escape: () => { if (panel !== 'overview') toOverview(); },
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

  let support: ReactNode;
  if (panel === 'class' && selected !== null) {
    support = (
      <ClassPanel
        model={model} cls={selected} assign={shownAssign} stats={shownStats} original={original}
        editing={editing} pinned={pinned.has(selected)}
        onPin={togglePin} onRevert={revert} onClose={toOverview}
        onPreview={previewMove} onMove={move}
      />
    );
  } else if (panel === 'take' && takeFor && editing) {
    support = (
      <TakePanel
        model={model} alias={takeFor} assign={history.assign} stats={editStats}
        onClose={toOverview} onPreview={previewMove} onMove={move}
      />
    );
  } else {
    support = (
      <OverviewPanel
        model={model} stats={shownStats} assign={shownAssign} original={original} editing={editing}
        onFocus={focusProfessor} onTake={takeOver} onRevert={revert} onRestoreAll={restoreAll}
      />
    );
  }
  // Remounted per subject, so a new panel fades in instead of swapping in place.
  const supportKey = panel === 'class' ? `class-${selected}` : panel === 'take' ? `take-${takeFor}` : 'overview';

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
        onProblems={toOverview}
      />
      <Box
        minH={0} display="grid" gridTemplateColumns="1fr" overflow="auto"
        style={{
          '--left': `${widths.left}px`, '--right': `${widths.right}px`,
        } as CSSProperties}
        css={{
          [SPLIT]: {
            overflow: 'hidden',
            gridTemplateColumns: `var(--left) ${GUTTER}px minmax(0, 1fr) ${GUTTER}px var(--right)`,
          },
        }}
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
        <FocusPane
          model={model} focus={focus} stats={shownStats} preview={preview?.stats ?? null}
          editing={editing} original={original} selected={selected} pins={pinned}
          scrollRequest={scrollRequest} onPick={pickClass}
          onClose={closeCard} onCloseAll={closeAllCards} onTake={takeOver}
        />
        <PaneResizer
          side="right" width={widths.right} min={PANE_LIMITS.right[0]} max={PANE_LIMITS.right[1]}
          onResize={resizeRight} onReset={resetRight}
          label="Redimensionar painel de apoio"
        />
        <Box
          as="aside" aria-label="Painel de apoio" bg="bg.panel" minH={0} overflow="auto"
          css={{
            [STACKED]: {
              overflow: 'visible', borderTop: '1px solid var(--chakra-colors-border)',
            },
          }}
        >
          <Box key={supportKey} animation="edit-fade-in 140ms ease-out">{support}</Box>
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
