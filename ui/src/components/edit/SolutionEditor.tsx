/**
 * "Editar solução": a full-screen workspace for adjusting a finished solution by
 * hand and, optionally, handing the rest back to the optimizer.
 *
 * Pieces, outermost first:
 * - `SolutionEditor` (this file) is the overlay. It asks the API for the
 *   instance (`POST /edit/context`, cached per data fingerprint), builds an
 *   `EditModel` from it and parses the solution CSV into the original
 *   assignment, then mounts `EditorWorkspace`, or says why it cannot.
 * - `EditorWorkspace` owns every piece of state. The assignment lives in a
 *   `History` (`utils/edit/history.ts`): the untouched original, the current
 *   assignment, undo and redo stacks of `Op`s, and the pinned classes. It is
 *   saved to sessionStorage under the solve's job id after every change
 *   (`utils/edit/draft.ts`), so leaving the editor keeps the draft.
 * - Figures are never stored: `allStats` / `objectives` (`utils/edit/stats.ts`)
 *   derive them from the assignment on each change, for the version on show
 *   (Original or Editada) and for a hovered move, which is applied to a copy of
 *   the assignment so the cards and the top bar can show it as a preview.
 * - The panes: `ProfessorList` (search and filters) opens `ProfessorCard`s in
 *   `FocusPane`, each with a `LoadBar`; the support panel shows `OverviewPanel`
 *   (breaches and edits), `ClassPanel` (who could take one class) or
 *   `TakePanel` (what one professor could take). Their buttons are
 *   `CandidateButton`s: hover or focus previews a move, click applies it as one
 *   `Op`. `EditorTopBar` shows the version switch, undo/redo, the actions and
 *   the objectives. `PaneResizer` sizes the side panes.
 * - "Reotimizar o resto" runs `useReoptimization`: it re-submits the original
 *   solve's data (`SolveSnapshot`, kept at submit) to `/solve` with the pinned
 *   classes as the `fixed` CSV, polls like Solver Setup does, and hands the
 *   result to `ReoptimizeDialog` as a proposal. Accepting it applies the
 *   changed classes as a single undoable `Op`; discarding drops it.
 */
import {
  useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type JSX, type ReactNode,
} from 'react';
import { Box, Button, HStack, Spinner, Text } from '@chakra-ui/react';
import { cacheEditContext, cachedEditContext, type SolveSnapshot } from '@/utils/edit/snapshot';
import { fetchEditContext, validationProblems } from '@/api/client';
import { ClassPanel } from '@/components/edit/ClassPanel';
import { ConsistencyBanner } from '@/components/edit/ConsistencyBanner';
import { EditorTopBar, type EditorView } from '@/components/edit/EditorTopBar';
import { FocusPane, type ScrollRequest } from '@/components/edit/FocusPane';
import { OverviewPanel } from '@/components/edit/OverviewPanel';
import { PaneResizer } from '@/components/edit/PaneResizer';
import { ProfessorList } from '@/components/edit/ProfessorList';
import { ReoptimizeDialog } from '@/components/edit/ReoptimizeDialog';
import { SPLIT, STACKED, GUTTER } from '@/components/edit/style';
import { TakePanel } from '@/components/edit/TakePanel';
import { ProblemBanner } from '@/components/ProblemBanner';
import { toaster } from '@/components/ui/toaster-instance';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useReoptimization } from '@/hooks/useReoptimization';
import { describeException } from '@/utils/apiError';
import { checkConsistency, type Discrepancy } from '@/utils/edit/consistency';
import { countLabel } from '@/utils/edit/format';
import { loadDraft, saveDraft } from '@/utils/edit/draft';
import {
  historyReducer, initialHistory, changedIds, type History, type Move, type Op,
} from '@/utils/edit/history';
import { buildModel, type EditModel } from '@/utils/edit/model';
import { openingView, type ProfessorFilter } from '@/utils/edit/search';
import { SolutionMismatchError, parseSolution, solutionCsv } from '@/utils/edit/solution';
import { allStats, objectives, totalProblems } from '@/utils/edit/stats';
import type { EditContext } from '@/utils/edit/types';
import type { ApiProblem, Content } from '@/types/solver';
import type { ErrorLocation } from '@/utils/errorLocation';
import { downloadText, timestamp } from '@/utils/solverResult';

const PANES_KEY = 'atridis-editar-paineis';

/** Width limits and defaults of the side panes, in px */
const PANE_LIMITS = { left: [200, 480], right: [280, 600] } as const;
const PANE_DEFAULTS = { left: 290, right: 360 } as const;

type PaneSide = keyof typeof PANE_LIMITS;
type PaneWidths = Partial<Record<PaneSide, number>>;

function warnPanesNotSaved(error: unknown): void {
  toaster.create({
    title: 'Não foi possível guardar a largura dos painéis',
    description: describeException(error),
    type: 'warning',
    duration: 5000,
    closable: true,
  });
}

function clampPane(side: PaneSide, px: number): number {
  const [min, max] = PANE_LIMITS[side];
  return Math.round(Math.min(max, Math.max(min, px)));
}

type Panel = 'overview' | 'class' | 'take';

interface WorkspaceProps {
  model: EditModel;
  original: string[];
  jobId: string;
  snapshot: SolveSnapshot;
  /** Where the editor's reading of `original` departs from the solver's reports */
  discrepancies: Discrepancy[];
  onClose: () => void;
  onGoTo: (location: ErrorLocation) => void;
}

function EditorWorkspace({
  model, original, jobId, snapshot, discrepancies, onClose, onGoTo,
}: WorkspaceProps): JSX.Element {
  const [acknowledged, setAcknowledged] = useState<boolean>(false);
  useEffect(() => {
    if (discrepancies.length) {
      console.error('Editor and optimizer disagree on this solution:', discrepancies);
    }
  }, [discrepancies]);

  const [history, dispatch] = useReducer(historyReducer, original, (solution): History => {
    const draft = loadDraft(jobId, model.classes.length, new Set(model.professors.map(p => p.alias)));
    return draft
      ? { original: solution, assign: draft.assign, past: draft.past, future: draft.future, pins: draft.pins }
      : initialHistory(solution);
  });

  const [view, setView] = useState<EditorView>('edit');
  const editing = view === 'edit';
  const editStats = useMemo(() => allStats(model, history.assign), [model, history.assign]);
  const editObjectives = useMemo(() => objectives(model, editStats), [model, editStats]);
  const originalStats = useMemo(() => allStats(model, original), [model, original]);
  const originalObjectives = useMemo(() => objectives(model, originalStats), [model, originalStats]);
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

  const preview = useMemo(() => {
    if (!hover || !editing) return null;
    const assign = history.assign.slice();
    assign[hover.cls] = hover.to;
    const stats = allStats(model, assign);
    return { stats, objectives: objectives(model, stats) };
  }, [hover, editing, history.assign, model]);

  const reoptimization = useReoptimization(model, snapshot);

  // Written after render so a toast's Undo reads the history as it is when clicked.
  const latest = useRef<History>(history);
  useEffect(() => {
    latest.current = history;
  });

  const draftWarned = useRef<boolean>(false);
  useEffect(() => {
    if (saveDraft(jobId, history) || draftWarned.current) return;
    draftWarned.current = true;
    toaster.create({
      title: 'O rascunho não está sendo guardado',
      description: 'O navegador recusou gravar as alterações. Elas continuam aqui enquanto o editor '
        + 'estiver aberto, mas se perdem ao recarregar a página.',
      type: 'warning',
      duration: 8000,
      closable: true,
    });
  }, [jobId, history]);

  const requestScroll = (alias: string): void => setScrollRequest(previous => ({
    alias, n: (previous?.n ?? 0) + 1,
  }));
  const openFirst = (alias: string): void => setFocus(open => (
    open.includes(alias) ? open : [alias, ...open]
  ));
  const toOverview = (): void => {
    setPanel('overview');
    setSelected(null);
  };

  const commit = (op: Op): void => {
    dispatch({ type: 'apply', op });
    toaster.create({
      description: op.label,
      type: 'info',
      duration: 6000,
      closable: true,
      action: {
        label: 'Desfazer',
        onClick: () => {
          if (latest.current.past.at(-1) !== op) {
            toaster.create({
              description: 'Esta alteração não é mais a última. Use Desfazer na barra superior.',
              type: 'info', duration: 5000, closable: true,
            });
            return;
          }
          dispatch({ type: 'undo' });
        },
      },
    });
  };

  const move = ({ cls, from, to }: Move): void => {
    const c = model.classes[cls];
    setHover(null);
    // Both ends of the move stay in view.
    setFocus(open => [from, to, ...open.filter(alias => alias !== from && alias !== to)]);
    commit({ label: `${c.label} (S${c.semester}): ${from} → ${to}`, changes: [{ cls, from, to }] });
  };
  const revert = (cls: number): void => {
    const c = model.classes[cls];
    commit({
      label: `${c.label} (S${c.semester}) volta para ${original[cls]}`,
      changes: [{ cls, from: history.assign[cls], to: original[cls] }],
    });
  };
  const restoreAll = (): void => {
    const ids = changedIds(history.assign, original);
    if (!ids.length) return;
    commit({
      label: `Original restaurada (${countLabel(ids.length, 'alteração', 'alterações')})`,
      changes: ids.map(cls => ({ cls, from: history.assign[cls], to: original[cls] })),
    });
  };

  const undo = (): void => {
    const op = history.past.at(-1);
    if (!op) return;
    dispatch({ type: 'undo' });
    toaster.create({ description: `Desfeito: ${op.label}`, type: 'info', duration: 4000, closable: true });
  };
  const redo = (): void => {
    const op = history.future.at(-1);
    if (!op) return;
    dispatch({ type: 'redo' });
    toaster.create({ description: `Refeito: ${op.label}`, type: 'info', duration: 4000, closable: true });
  };

  const switchView = (next: EditorView): void => {
    setView(next);
    setHover(null);
  };

  const pickClass = (cls: number): void => {
    setSelected(cls);
    setPanel('class');
    openFirst(shownAssign[cls]);
  };
  const focusProfessor = (alias: string): void => {
    if (focus.includes(alias)) {
      requestScroll(alias);
      return;
    }
    setFocus([alias]);
    if (panel === 'take') setPanel('overview');
  };
  const addProfessor = (alias: string): void => {
    if (!focus.includes(alias)) setFocus(open => [...open, alias]);
    requestScroll(alias);
  };
  const takeOver = (alias: string): void => {
    setTakeFor(alias);
    setPanel('take');
    openFirst(alias);
  };

  const exportCsv = (): void => {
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

  const acceptProposal = (changes: Move[]): void => {
    dispatch({
      type: 'apply',
      op: {
        label: `Reotimização do resto (${countLabel(changes.length, 'alteração', 'alterações')})`,
        changes,
        byOptimizer: true,
      },
    });
    reoptimization.dismiss();
    setFocus(open => [...new Set([...changes.flatMap(c => [c.from, c.to]), ...open])]);
    toaster.create({
      description: `Proposta aceita: ${countLabel(changes.length, 'turma mudou', 'turmas mudaram')} de professor.`,
      type: 'success', duration: 6000, closable: true,
    });
  };

  const leaveFor = (location: ErrorLocation): void => {
    onClose();
    onGoTo(location);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (reoptimization.state.phase !== 'idle') return;
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea');
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        if (typing) return;
        event.preventDefault();
        if (!editing) return;
        if (event.shiftKey) redo();
        else undo();
      } else if (event.key === 'Escape' && panel !== 'overview' && !typing) {
        toOverview();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const [stored, setStored] = usePersistentState<PaneWidths>(PANES_KEY, {}, warnPanesNotSaved, 'local');
  const widths = (['left', 'right'] as const).reduce(
    (acc, side) => {
      const saved = stored?.[side];
      acc[side] = clampPane(side, typeof saved === 'number' && Number.isFinite(saved) ? saved : PANE_DEFAULTS[side]);
      return acc;
    },
    { left: 0, right: 0 } as Record<PaneSide, number>,
  );
  const resize = (side: PaneSide) => (px: number): void => setStored({ ...stored, [side]: clampPane(side, px) });
  const resetPane = (side: PaneSide) => (): void => {
    const rest = { ...stored };
    delete rest[side];
    setStored(rest);
  };

  const pinned = useMemo(() => new Set(history.pins), [history.pins]);
  const current = useMemo(
    () => ({ stats: editStats, objectives: editObjectives }),
    [editStats, editObjectives],
  );

  let support: ReactNode;
  if (panel === 'class' && selected !== null) {
    support = (
      <ClassPanel
        model={model} cls={selected} assign={shownAssign} stats={shownStats} original={original}
        editing={editing} pinned={pinned.has(selected)}
        onPin={cls => dispatch({ type: 'togglePin', cls })} onRevert={revert} onClose={toOverview}
        onPreview={setHover} onMove={move}
      />
    );
  } else if (panel === 'take' && takeFor && editing) {
    support = (
      <TakePanel
        model={model} alias={takeFor} assign={history.assign} stats={editStats}
        onClose={toOverview} onPreview={setHover} onMove={move}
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

  const warn = discrepancies.length > 0 && !acknowledged;
  return (
    <Box
      gridRow="1 / -1" minH={0} display="grid"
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
        onReoptimize={() => reoptimization.start(history.assign, pinned)}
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
          onResize={resize('left')} onReset={resetPane('left')}
          label="Redimensionar lista de professores"
        />
        <FocusPane
          model={model} focus={focus} stats={shownStats} preview={preview?.stats ?? null}
          editing={editing} assign={shownAssign} original={original} selected={selected} pins={pinned}
          scrollRequest={scrollRequest} onPick={pickClass}
          onClose={alias => setFocus(open => open.filter(a => a !== alias))}
          onCloseAll={() => setFocus([])} onTake={takeOver}
        />
        <PaneResizer
          side="right" width={widths.right} min={PANE_LIMITS.right[0]} max={PANE_LIMITS.right[1]}
          onResize={resize('right')} onReset={resetPane('right')}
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
          {support}
        </Box>
      </Box>
      <ReoptimizeDialog
        model={model} reoptimization={reoptimization} assign={history.assign} pins={pinned}
        current={current} onAccept={acceptProposal}
        onUnpin={cls => dispatch({ type: 'togglePin', cls })} onGoTo={leaveFor}
      />
    </Box>
  );
}

/** The full-screen frame every state of the editor sits in */
function EditorFrame({ children }: { children: ReactNode }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null);

  // Keyboard focus moves in, and returns to the button that opened the editor.
  useEffect(() => {
    const opener = document.activeElement;
    frame.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  return (
    <Box
      ref={frame} role="dialog" aria-modal="true" aria-label="Editar solução" tabIndex={-1}
      position="fixed" inset={0} zIndex={200} bg="bg.subtle" color="fg" display="grid"
      gridTemplateRows="auto minmax(0, 1fr)" outline="none" overscrollBehavior="contain"
      fontVariantNumeric="tabular-nums"
    >
      {children}
    </Box>
  );
}

function Notice({ children, onClose }: { children: ReactNode; onClose: () => void }): JSX.Element {
  return (
    <Box gridRow="1 / -1" p={6} display="grid" gap={4} alignContent="start" justifyItems="start" maxW="720px">
      {children}
      <Button variant="outline" onClick={onClose}>Fechar</Button>
    </Box>
  );
}

type Load =
  | { status: 'loading' }
  | { status: 'failed'; message: string; problems: ApiProblem[] | null }
  | { status: 'ready'; context: EditContext };

interface SolutionEditorProps {
  /** The solve's job id: the key of its draft */
  jobId: string;
  /** The solution CSV the solve produced */
  solution: string;
  /** The solve's Global Results table, which the editor's objectives are checked against */
  globalResults: Content;
  /** The solve's professor report, which the editor's per-professor figures are checked against */
  professorResults: Content;
  /** What the solve was sent: the instance the solution is edited against */
  snapshot: SolveSnapshot;
  /** Fingerprint of `snapshot`'s data, under which the instance is cached */
  fingerprint: string;
  /** Closes the editor; the draft stays */
  onClose: () => void;
  /** Leaves the editor for the sheet a problem points at */
  onGoTo: (location: ErrorLocation) => void;
}

/** The editor's overlay: loads the instance, then hands over to the workspace */
export function SolutionEditor({
  jobId, solution, globalResults, professorResults, snapshot, fingerprint, onClose, onGoTo,
}: SolutionEditorProps): JSX.Element {
  const [load, setLoad] = useState<Load>(() => {
    const cached = cachedEditContext(fingerprint);
    return cached ? { status: 'ready', context: cached } : { status: 'loading' };
  });

  useEffect(() => {
    if (cachedEditContext(fingerprint)) return;
    let subscribed = true;
    fetchEditContext(snapshot.payload).then(
      context => {
        cacheEditContext(fingerprint, context);
        if (subscribed) setLoad({ status: 'ready', context });
      },
      (error: unknown) => {
        if (!subscribed) return;
        const problems = validationProblems(error);
        setLoad({
          status: 'failed',
          message: problems ? 'Os dados desta otimização foram recusados.' : describeException(error),
          problems,
        });
      },
    );
    return () => {
      subscribed = false;
    };
  }, [fingerprint, snapshot]);

  const prepared = useMemo(() => {
    if (load.status !== 'ready') return null;
    try {
      const model = buildModel(load.context);
      const original = parseSolution(model, solution);
      const discrepancies = checkConsistency(model, original, globalResults, professorResults);
      return { model, original, discrepancies, error: null };
    } catch (error: unknown) {
      return {
        model: null, original: null, discrepancies: [],
        error: error instanceof SolutionMismatchError ? error.message : describeException(error),
      };
    }
  }, [load, solution, globalResults, professorResults]);

  const leaveFor = (location: ErrorLocation): void => {
    onClose();
    onGoTo(location);
  };

  return (
    <EditorFrame>
      {load.status === 'loading' && (
        <Notice onClose={onClose}>
          <HStack gap={3}>
            <Spinner size="sm" />
            <Text>Carregando os dados da otimização…</Text>
          </HStack>
        </Notice>
      )}
      {load.status === 'failed' && (
        <Notice onClose={onClose}>
          <ProblemBanner
            title="Não foi possível abrir a edição"
            error={load.message}
            problems={load.problems}
            onGoTo={leaveFor}
          />
        </Notice>
      )}
      {prepared?.error && (
        <Notice onClose={onClose}>
          <ProblemBanner title="Não foi possível abrir a edição" error={prepared.error} />
        </Notice>
      )}
      {prepared?.model && (
        <EditorWorkspace
          key={jobId}
          model={prepared.model}
          original={prepared.original}
          jobId={jobId}
          snapshot={snapshot}
          discrepancies={prepared.discrepancies}
          onClose={onClose}
          onGoTo={onGoTo}
        />
      )}
    </EditorFrame>
  );
}
