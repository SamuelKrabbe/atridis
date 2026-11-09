/** "Editar solução": tela cheia para ajustar à mão uma solução pronta e reotimizar o resto */
import {
  useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent, type ReactNode,
} from 'react';
import { Box, Button, Spinner, Text } from '@chakra-ui/react';
import { cacheEditContext, cachedEditContext, type SolveSnapshot } from '@/utils/edit/snapshot';
import { fetchEditContext, validationProblems } from '@/api/client';
import { EditorWorkspace } from '@/components/edit/EditorWorkspace';
import { Snackbar } from '@/components/edit/Snackbar';
import { useSnackbar } from '@/hooks/useSnackbar';
import { useStableCallback } from '@/hooks/useStableCallback';
import { CLOSE_MS } from '@/components/edit/style';
import { ProblemBanner } from '@/components/ProblemBanner';
import { describeException } from '@/utils/apiError';
import { checkConsistency } from '@/utils/edit/consistency';
import { buildModel } from '@/utils/edit/model';
import { SolutionMismatchError, parseSolution } from '@/utils/edit/solution';
import type { EditContext } from '@/utils/edit/types';
import type { ApiProblem, Content } from '@/types/solver';
import type { ErrorLocation } from '@/utils/errorLocation';

const TABBABLE = 'a[href], button, input, select, textarea, [tabindex]';

/** Elementos que o Tab alcança no quadro; os de painel fechado ficam sob `inert` */
function tabbables(frame: HTMLElement): HTMLElement[] {
  return Array.from(frame.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    element => element.tabIndex >= 0 && !element.matches(':disabled')
      && !element.closest('[inert]') && element.getClientRects().length > 0,
  );
}

/** Quadro em tela cheia do editor: diálogo modal com o próprio laço de foco */
function EditorFrame({ closing, children }: { closing: boolean; children: ReactNode }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null);

  // O foco do teclado entra e volta ao botão que abriu o editor.
  useEffect(() => {
    const opener = document.activeElement;
    frame.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  // Os diálogos do Chakra ficam em portais e têm o próprio laço de foco; só o Tab que nasce
  // dentro do quadro precisa voltar a ele.
  const trapTab = (event: KeyboardEvent<HTMLDivElement>): void => {
    const root = frame.current;
    if (event.key !== 'Tab' || !root || !root.contains(event.target as Node)) return;
    const items = tabbables(root);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === root)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <Box
      ref={frame} role="dialog" aria-modal="true" aria-label="Editar solução" tabIndex={-1}
      onKeyDown={trapTab}
      position="fixed" inset={0} zIndex={200} bg="bg.subtle" color="fg" display="grid"
      gridTemplateRows="auto minmax(0, 1fr)" outline="none" overscrollBehavior="contain"
      fontVariantNumeric="tabular-nums" pointerEvents={closing ? 'none' : undefined}
      animation={closing ? `edit-fade-out ${CLOSE_MS}ms ease-in forwards` : 'edit-fade-in 140ms ease-out'}
      css={{
        // `visibility: hidden` não para uma animação infinita.
        '& [inert] .edit-spinner': { animationPlayState: 'paused' },
        '@media (prefers-reduced-motion: reduce)': {
          // O spinner continua girando: parado, parece que a página travou.
          '&, & *:not(.edit-spinner)': { animation: 'none !important', transition: 'none !important' },
        },
      }}
    >
      {children}
    </Box>
  );
}

/** Exibido até o workspace montar, o que demora um pouco em máquina lenta */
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
  /** Job id da execução ou id da avaliação; chave do rascunho */
  jobId: string;
  solution: string;
  /** Resultados globais da execução, para conferir os objetivos do editor */
  globalResults: Content;
  /** Relatório de professores da execução, para conferir os números do editor */
  professorResults: Content;
  /** Dados enviados à execução: a instância em que a solução é editada */
  snapshot: SolveSnapshot;
  /** Fingerprint dos dados de `snapshot`, chave do cache da instância */
  fingerprint: string;
  /** Fecha o editor; o rascunho continua salvo */
  onClose: () => void;
  /** Sai do editor e vai à planilha que um problema aponta */
  onGoTo: (location: ErrorLocation) => void;
}

/** Overlay do editor: carrega a instância e a passa ao workspace */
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

  // A primeira renderização do workspace trava a página em máquina lenta, então ela espera o
  // spinner aparecer.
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

  // Ir a uma planilha fecha na hora: desmontado depois, o quadro devolveria o foco ao botão
  // que o abriu, tirando-o da célula apontada.
  const leaveFor = (location: ErrorLocation): void => {
    onClose();
    onGoTo(location);
  };

  const [closing, setClosing] = useState<boolean>(false);
  const close = (): void => setClosing(true);
  const finishClose = useStableCallback(onClose);
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(finishClose, CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [closing, finishClose]);

  return (
    <EditorFrame closing={closing}>
      {(load.status === 'loading' || (load.status === 'ready' && !prepared)) && <Opening onClose={close} />}
      {load.status === 'failed' && (
        <Notice onClose={close}>
          <ProblemBanner
            title="Não foi possível abrir a edição"
            error={load.message}
            problems={load.problems}
            onGoTo={leaveFor}
          />
        </Notice>
      )}
      {prepared?.error && (
        <Notice onClose={close}>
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
          onClose={close}
          onGoTo={leaveFor}
        />
      )}
      <Snackbar message={snackbar.message} onHide={snackbar.hide} />
    </EditorFrame>
  );
}
