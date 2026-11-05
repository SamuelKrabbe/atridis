import { asProblems } from '@/utils/apiError';
import type { ApiProblem, SolveJobStatusResponse, SolveProgress } from '@/types/solver';

/** Comandos aceitos por uma execução em andamento */
export type SolveCommand = 'skip' | 'abort';

/** Comando enviado a uma execução, com o objetivo em curso no envio */
export interface IssuedCommand {
  command: SolveCommand;
  stageKey: string;
}

/**
 * O comando que ainda não surtiu efeito, se houver. Pular deixa de estar
 * pendente quando o otimizador passa do objetivo em que foi enviado; abortar
 * vale até a execução terminar.
 */
export function pendingCommand(
  issued: IssuedCommand | null, progress: SolveProgress | null | undefined,
): SolveCommand | null {
  return issued && (issued.command === 'abort' || issued.stageKey === progress?.stage_key)
    ? issued.command
    : null;
}

/**
 * O que uma execução FAILED reporta: a mensagem do otimizador como título e o
 * núcleo de inviabilidade, se houver, como problemas com destino.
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
