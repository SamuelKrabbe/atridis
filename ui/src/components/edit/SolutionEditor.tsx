/**
 * "Editar solução": tela cheia para ajustar à mão uma solução pronta e, se quiser, devolver
 * o resto ao otimizador.
 *
 * - `SolutionEditor` (este arquivo) busca a instância (`POST /edit/context`, em cache pelo
 *   fingerprint dos dados), monta o `EditModel` e abre o `EditorWorkspace`.
 * - `EditorWorkspace` guarda o estado e os painéis. A atribuição fica num `History`
 *   (`utils/edit/history.ts`), salvo no sessionStorage pelo job id a cada mudança
 *   (`utils/edit/draft.ts`).
 * - Os números não são guardados: `allStats` / `objectives` (`utils/edit/stats.ts`) os
 *   derivam da atribuição. `allStats` reaproveita o objeto de cada professor que a mudança
 *   não afetou, e os painéis memoizados dependem disso para o editor continuar ágil.
 * - "Reotimizar o resto" chama `useReoptimization`: reenvia os dados da solução original
 *   (`SolveSnapshot`) a `/solve` com as turmas fixadas no CSV `fixed` e entrega o resultado
 *   ao `ReoptimizeDialog` como proposta. Aceitá-la vira uma única `Op`, que se desfaz.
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

/** Quadro em tela cheia que contém todo o estado do editor */
function EditorFrame({ children }: { children: ReactNode }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null);

  // O foco do teclado entra e volta ao botão que abriu o editor.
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
