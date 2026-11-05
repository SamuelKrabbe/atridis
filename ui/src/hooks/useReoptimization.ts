import { useCallback, useEffect, useRef, useState } from 'react';
import { commandSolve, submitSolve, validationProblems } from '@/api/client';
import { useSolveJobPolling } from '@/hooks/useSolveJobPolling';
import { toaster } from '@/components/ui/toaster-instance';
import { describeException } from '@/utils/apiError';
import type { EditModel } from '@/utils/edit/model';
import type { SolveSnapshot } from '@/utils/edit/snapshot';
import { parseSolution, solutionCsv } from '@/utils/edit/solution';
import { failedJob, type IssuedCommand, type SolveCommand } from '@/utils/solveJob';
import type { ApiProblem, SolveJobStatusResponse, SolveProgress } from '@/types/solver';

/** Where a reoptimization stands, from the click to the user's answer */
export type Reoptimization =
  | { phase: 'idle' }
  | {
    phase: 'running';
    jobId: string | null;
    /** Null while queued, before a solver slot comes free */
    progress: SolveProgress | null;
    /** A command sent and not yet answered by the run ending or moving on */
    issued: IssuedCommand | null;
  }
  | { phase: 'failed'; message: string; problems: ApiProblem[] | null }
  | {
    phase: 'proposal';
    /** The whole assignment the solver arrived at */
    assign: string[];
    /** The run was interrupted: this is the best it had found by then */
    aborted: boolean;
  };

/** A reoptimization's state, and what the dialog can do to it */
export interface ReoptimizationControls {
  state: Reoptimization;
  /** Queues the solve with `pinned` fixed. Fixes a snapshot of `assign` into the request. */
  start: (assign: string[], pinned: ReadonlySet<number>) => void;
  /** Asks the running solve to skip its current stage or to stop with its best */
  command: (command: SolveCommand) => void;
  /** Stops a running solve and drops whatever it would have produced */
  cancel: () => void;
  /** Back to idle, from a failure or a proposal */
  dismiss: () => void;
}

/** Stops a run nobody waits for any more, which otherwise holds a solver slot until its lease lapses */
function abandon(jobId: string): void {
  commandSolve(jobId, 'abort').catch((error: unknown) => {
    console.error('Error aborting an abandoned reoptimization:', error);
    toaster.create({
      title: 'A reotimização abandonada pode levar até dois minutos para parar',
      description: describeException(error),
      type: 'warning', duration: 6000, closable: true,
    });
  });
}

/**
 * Re-solves what the user did not pin, against the data the original solve used.
 *
 * It is the editor's own run of the flow Solver Setup drives: submit, poll the
 * job, renew the lease by polling. The result is not applied here, only handed
 * back as a proposal for the user to accept or discard.
 */
export function useReoptimization(
  model: EditModel, snapshot: SolveSnapshot,
): ReoptimizationControls {
  const [state, setState] = useState<Reoptimization>({ phase: 'idle' });

  const jobId = state.phase === 'running' ? state.jobId : null;
  // Counts starts, so a submit answered after a cancel cannot revive the run.
  const attempt = useRef<number>(0);

  const runningJob = useRef<string | null>(null);
  useEffect(() => {
    runningJob.current = jobId;
  }, [jobId]);
  // Closing the editor mid-run counts as a cancel.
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
      // The dialog stops waiting, so the run must not keep its solver slot.
      if (jobId) abandon(jobId);
      fail(error);
    },
  );

  const start = useCallback((assign: string[], pinned: ReadonlySet<number>): void => {
    const mine = ++attempt.current;
    setState({ phase: 'running', jobId: null, progress: null, issued: null });
    void submitSolve(
      snapshot.payload, snapshot.stages, snapshot.noTimeLimit,
      // An empty file is not a solution: with nothing pinned the run is free.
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
    // Without an id the submit is still in flight; start() aborts the job once it answers.
    if (state.phase === 'running' && state.jobId) {
      void sendCommand(state.jobId, 'abort', 'Não foi possível cancelar a reotimização');
    }
    setState({ phase: 'idle' });
  }, [state, sendCommand]);

  const dismiss = useCallback((): void => setState({ phase: 'idle' }), []);

  return { state, start, command, cancel, dismiss };
}
