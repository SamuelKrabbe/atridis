import { asProblems } from '@/utils/apiError';
import type {
  ApiProblem, SolveJobStatus, SolveJobStatusResponse, SolvePause, SolveProgress,
} from '@/types/solver';

/** Comandos aceitos por uma execução em andamento */
export type SolveCommand = 'skip' | 'abort' | 'pause' | 'resume';

/** Comando enviado a uma execução, com o objetivo em curso no envio */
export interface IssuedCommand {
  command: SolveCommand;
  stageKey: string;
}

/**
 * O comando que ainda não surtiu efeito, se houver. Pular deixa de estar
 * pendente quando o otimizador passa do objetivo em que foi enviado;
 * interromper vale até a execução terminar; pausar, até o status ser PAUSED;
 * continuar, até deixar de ser ou até a execução aguardar vaga, o que pode
 * levar minutos.
 */
export function pendingCommand(
  issued: IssuedCommand | null,
  progress: SolveProgress | null | undefined,
  status?: SolveJobStatus,
  pause?: SolvePause,
): SolveCommand | null {
  if (!issued) return null;
  switch (issued.command) {
    case 'abort':
      return 'abort';
    case 'skip':
      return issued.stageKey === progress?.stage_key ? 'skip' : null;
    case 'pause':
      return status === 'PAUSED' ? null : 'pause';
    case 'resume':
      return status === 'PAUSED' && !pause?.waiting_slot ? 'resume' : null;
  }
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

/** Segundos restantes como "mm:ss" */
export function formatCountdown(seconds: number): string {
  const whole: number = Math.max(0, Math.ceil(seconds));
  const minutes: string = String(Math.floor(whole / 60)).padStart(2, '0');
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}
