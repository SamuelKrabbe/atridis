/**
 * "Editar solução": a full-screen workspace for adjusting a finished solution by
 * hand and, optionally, handing the rest back to the optimizer.
 *
 * Pieces, outermost first:
 * - `SolutionEditor` (this file) is the overlay. It asks the API for the
 *   instance (`POST /edit/context`, cached per data fingerprint), builds an
 *   `EditModel` from it and parses the solution CSV into the original
 *   assignment, then mounts `EditorWorkspace`, or says why it cannot. It also
 *   holds the `Snackbar`, where the editor's info notices (a move, an undo)
 *   go; errors and warnings use the app's toaster.
 * - `EditorWorkspace` owns every piece of state and lays out the panes. The
 *   assignment lives in a `History` (`utils/edit/history.ts`), driven by
 *   `useEditorHistory`: the untouched original, the current assignment, undo
 *   and redo stacks of `Op`s, and the pinned classes. It is saved to
 *   sessionStorage under the solve's job id after every change
 *   (`utils/edit/draft.ts`), so leaving the editor keeps the draft.
 *   `usePaneWidths` and `useEditorShortcuts` hold the pane sizes and the keys.
 * - Figures are never stored: `allStats` / `objectives` (`utils/edit/stats.ts`)
 *   derive them from the assignment on each change, for the version on show
 *   (Original or Editada) and for a hovered move, which is applied to a copy of
 *   the assignment so the cards and the top bar can show it as a preview.
 *   `allStats` keeps the object of every professor a change did not touch, and
 *   the panes are memoized on it; that is what keeps the editor responsive.
 * - The panes: `ProfessorList` (search and filters) opens `ProfessorCard`s in
 *   `FocusPane`, each with a `LoadBar`. With no card open, the center shows
 *   `OverviewPanel` (breaches and edits) instead. The side pane opens on demand
 *   with `ClassPanel` (who could take one class), `TakePanel` (what one
 *   professor could take) or, from the problem count, `OverviewPanel`. The
 *   class and take panels' buttons are `CandidateButton`s: hover or focus
 *   previews a move, click applies it as one `Op`. `EditorTopBar` shows the
 *   version switch, undo/redo, the actions and the objectives. `PaneResizer`
 *   sizes the side panes.
 * - "Reotimizar o resto" runs `useReoptimization`: it re-submits the original
 *   solve's data (`SolveSnapshot`, kept at submit) to `/solve` with the pinned
 *   classes as the `fixed` CSV, polls like Solver Setup does, and hands the
 *   result to `ReoptimizeDialog` as a proposal. Accepting it applies the
 *   changed classes as a single undoable `Op`; discarding drops it.
 */
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Box, Button, Spinner, Text } from '@chakra-ui/react';
import { cacheEditContext, cachedEditContext, type SolveSnapshot } from '@/utils/edit/snapshot';
import { fetchEditContext, validationProblems } from '@/api/client';
import { EditorWorkspace } from '@/components/edit/EditorWorkspace';
import { Snackbar } from '@/components/edit/Snackbar';
import { useSnackbar } from '@/hooks/useSnackbar';
import { ProblemBanner } from '@/components/ProblemBanner';
import { describeException } from '@/utils/apiError';
import { checkConsistency } from '@/utils/edit/consistency';
import { buildModel } from '@/utils/edit/model';
import { SolutionMismatchError, parseSolution } from '@/utils/edit/solution';
import type { EditContext } from '@/utils/edit/types';
import type { ApiProblem, Content } from '@/types/solver';
import type { ErrorLocation } from '@/utils/errorLocation';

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
      fontVariantNumeric="tabular-nums" animation="edit-fade-in 140ms ease-out"
      css={{
        '@media (prefers-reduced-motion: reduce)': {
          // The spinner keeps turning: a frozen one reads as a hung page.
          '&, & *:not(.edit-spinner)': { animation: 'none !important', transition: 'none !important' },
        },
      }}
    >
      {children}
    </Box>
  );
}

/** Shown until the workspace has mounted, which takes a moment on a slow machine */
function Opening({ onClose }: { onClose: () => void }): JSX.Element {
  return (
    <Box gridRow="1 / -1" display="grid" placeItems="center" p={6}>
      <Box display="grid" gap={4} justifyItems="center" textAlign="center">
        <Spinner className="edit-spinner" size="lg" color="brand.solid" borderWidth="3px" />
        <Text color="fg.muted">Abrindo o editor…</Text>
        <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
      </Box>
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

  // The workspace's first render blocks the page for a while on a slow machine,
  // so it waits until the spinner has been painted.
  const [painted, setPainted] = useState<boolean>(false);
  useEffect(() => {
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, []);

  const snackbar = useSnackbar();

  const prepared = useMemo(() => {
    if (load.status !== 'ready' || !painted) return null;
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
  }, [load, painted, solution, globalResults, professorResults]);

  const leaveFor = (location: ErrorLocation): void => {
    onClose();
    onGoTo(location);
  };

  return (
    <EditorFrame>
      {(load.status === 'loading' || (load.status === 'ready' && !prepared)) && <Opening onClose={onClose} />}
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
          notify={snackbar.show}
          onClose={onClose}
          onGoTo={onGoTo}
        />
      )}
      <Snackbar message={snackbar.message} onHide={snackbar.hide} />
    </EditorFrame>
  );
}
