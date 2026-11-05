import { asProblems } from '@/utils/apiError';
import type { ApiProblem, SolveJobStatusResponse, SolveProgress } from '@/types/solver';

/** What a running solve can be told to do */
export type SolveCommand = 'skip' | 'abort';

/** A command sent to a run, with the objective it was sent against */
export interface IssuedCommand {
  command: SolveCommand;
  stageKey: string;
}

/**
 * The command still waiting to take effect, if any. A skip stops pending the
 * moment the solver moves past the objective it was issued against; an abort
 * holds until the job ends, since nothing after it changes.
 */
export function pendingCommand(
  issued: IssuedCommand | null, progress: SolveProgress | null | undefined,
): SolveCommand | null {
  return issued && (issued.command === 'abort' || issued.stageKey === progress?.stage_key)
    ? issued.command
    : null;
}

/**
 * What a FAILED job record reports: the solver's own message as the headline,
 * and the infeasibility core, when there is one, as problems to jump to.
 */
export function failedJob(status: SolveJobStatusResponse): {
  message: string;
  problems: ApiProblem[] | null;
} {
  return {
    message: status.error
      || 'O otimizador parou sem produzir uma solução e não informou o motivo.',
    problems: status.problems?.length ? asProblems(status.problems) : null,
  };
}
