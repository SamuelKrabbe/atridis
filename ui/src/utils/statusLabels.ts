/** Display labels only: the status values stay English, since the code routes on them. */
const STATUS_LABELS: Record<string, string> = {
  OPTIMAL: 'ótima',
  FEASIBLE: 'viável',
  INFEASIBLE: 'inviável',
  UNKNOWN: 'desconhecida',
  MODEL_INVALID: 'modelo inválido',
  EVALUATED: 'avaliada',
  ABORTED: 'interrompida',
  PENDING: 'pendente',
  RUNNING: 'em execução',
  SKIPPED: 'pulada',
  FAILED: 'falhou',
  COMPLETED: 'concluída',
};

/** The pt-BR label for a status, or the status itself when none is defined */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return STATUS_LABELS.UNKNOWN;
  return STATUS_LABELS[status] ?? status;
}
