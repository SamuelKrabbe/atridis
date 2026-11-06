import { useCallback, useEffect, useRef, useState } from 'react';
import {
  commandSolve, isJobGone, submitSolve, validationProblems,
} from '@/api/client';
import { useSolveJobPolling } from '@/hooks/useSolveJobPolling';
import { toaster } from '@/components/ui/toaster-instance';
import { describeException } from '@/utils/apiError';
import type { EditModel } from '@/utils/edit/model';
import type { SolveSnapshot } from '@/utils/edit/snapshot';
import { parseSolution, solutionCsv } from '@/utils/edit/solution';
import { failedJob, type IssuedCommand, type SolveCommand } from '@/utils/solveJob';
import type { ApiProblem, SolveJobStatusResponse, SolveProgress } from '@/types/solver';

/** Fase de uma reotimização, do clique até a decisão do usuário */
export type Reoptimization =
  | { phase: 'idle' }
  | {
    phase: 'running';
    jobId: string | null;
    /** Null enquanto a execução espera na fila por uma vaga do otimizador */
    progress: SolveProgress | null;
    /** Comando enviado que ainda não surtiu efeito */
    issued: IssuedCommand | null;
  }
  | { phase: 'failed'; message: string; problems: ApiProblem[] | null }
  | {
    phase: 'proposal';
    /** A atribuição completa proposta pelo otimizador */
    assign: string[];
    /** `true` se a execução foi interrompida: é a melhor solução até agora */
    aborted: boolean;
  };

/** O estado de uma reotimização e os comandos do diálogo */
export interface ReoptimizationControls {
  state: Reoptimization;
  /** Enfileira uma execução que mantém as turmas de `pinned` como estão em `assign` */
  start: (assign: string[], pinned: ReadonlySet<number>) => void;
  /** Pula a etapa atual ou para com a melhor solução até agora */
  command: (command: SolveCommand) => void;
  /** Interrompe a execução e descarta o resultado */
  cancel: () => void;
  /** Volta a `idle` após uma falha ou proposta */
  dismiss: () => void;
}

/**
 * Interrompe uma execução abandonada, que senão ocuparia uma vaga do otimizador
 * até o prazo de acompanhamento expirar
 */
function abandon(jobId: string): void {
  commandSolve(jobId, 'abort').catch((error: unknown) => {
    console.error('Error aborting an abandoned reoptimization:', error);
    if (isJobGone(error)) return;
    toaster.create({
      title: 'A reotimização abandonada pode demorar a parar',
      description: describeException(error),
      type: 'warning', duration: 6000, closable: true,
    });
  });
}

/**
 * Reotimiza as turmas não fixadas, sobre os dados da execução original. O
 * resultado volta como proposta para o usuário aceitar ou descartar.
 */
export function useReoptimization(
  model: EditModel, snapshot: SolveSnapshot,
): ReoptimizationControls {
  const [state, setState] = useState<Reoptimization>({ phase: 'idle' });

  const jobId = state.phase === 'running' ? state.jobId : null;
  // Numera os envios: a resposta de um envio já cancelado não pode reviver a execução.
  const attempt = useRef<number>(0);

  const runningJob = useRef<string | null>(null);
  useEffect(() => {
    runningJob.current = jobId;
  }, [jobId]);
  // Fechar o editor durante a execução conta como cancelamento.
  useEffect(() => () => {
    attempt.current++;
    if (runningJob.current) abandon(runningJob.current);
  }, []);

  const fail = useCallback((error: unknown): void => {
    const found = validationProblems(error);
    setState({
      phase: 'failed',
      message: found ? 'Os dados enviados foram recusados.' : describeException(error),
      problems: found,
    });
  }, []);

  useSolveJobPolling(
    jobId,
    (status: SolveJobStatusResponse): void => {
      if (status.status === 'COMPLETED' && status.data) {
        try {
          setState({
            phase: 'proposal',
            assign: parseSolution(model, status.data.solution.content as string),
            aborted: status.data.status === 'ABORTED',
          });
        } catch (error: unknown) {
          fail(error);
        }
      } else if (status.status === 'FAILED') {
        setState({ phase: 'failed', ...failedJob(status) });
      } else {
        setState(current => (current.phase === 'running'
          ? { ...current, progress: status.progress ?? null }
          : current));
      }
    },
    (error: unknown): void => {
      // O diálogo parou de esperar; a execução não pode ficar com a vaga do otimizador.
      if (jobId) abandon(jobId);
      fail(error);
    },
  );

  const start = useCallback((assign: string[], pinned: ReadonlySet<number>): void => {
    const mine = ++attempt.current;
    setState({ phase: 'running', jobId: null, progress: null, issued: null });
    void submitSolve(
      snapshot.payload, snapshot.stages, snapshot.noTimeLimit,
      // Sem turma fixada não há `fixed`: um CSV vazio não é solução.
      pinned.size ? solutionCsv(model, assign, pinned) : undefined,
    ).then(
      submitted => {
        if (attempt.current !== mine) {
          abandon(submitted.job_id);
          return;
        }
        setState(current => (current.phase === 'running'
          ? { ...current, jobId: submitted.job_id }
          : current));
      },
      (error: unknown) => {
        if (attempt.current === mine) fail(error);
      },
    );
  }, [model, snapshot, fail]);

  const sendCommand = useCallback(async (
    id: string, command: SolveCommand, title: string,
  ): Promise<void> => {
    try {
      await commandSolve(id, command);
    } catch (error: unknown) {
      toaster.create({
        title, description: describeException(error), type: 'error', duration: 5000, closable: true,
      });
      setState(current => (current.phase === 'running' ? { ...current, issued: null } : current));
    }
  }, []);

  const command = useCallback((next: SolveCommand): void => {
    if (state.phase !== 'running' || !state.jobId) return;
    setState({ ...state, issued: { command: next, stageKey: state.progress?.stage_key ?? '' } });
    void sendCommand(
      state.jobId, next,
      next === 'skip' ? 'Não foi possível avançar' : 'Não foi possível interromper',
    );
  }, [state, sendCommand]);

  const cancel = useCallback((): void => {
    attempt.current++;
    // Sem id, o envio ainda não respondeu; start() interrompe o job quando
    // responder.
    if (state.phase === 'running' && state.jobId) {
      void sendCommand(state.jobId, 'abort', 'Não foi possível cancelar a reotimização');
    }
    setState({ phase: 'idle' });
  }, [state, sendCommand]);

  const dismiss = useCallback((): void => setState({ phase: 'idle' }), []);

  return { state, start, command, cancel, dismiss };
}
