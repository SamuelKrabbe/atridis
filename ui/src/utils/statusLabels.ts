/** Só rótulos: os valores de status ficam em inglês porque o código roteia por eles */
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
  PAUSED: 'pausada',
  SKIPPED: 'pulada',
  FAILED: 'falhou',
  COMPLETED: 'concluída',
};

/** Rótulo pt-BR de um status, ou o próprio status se não houver */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return STATUS_LABELS.UNKNOWN;
  return STATUS_LABELS[status] ?? status;
}
