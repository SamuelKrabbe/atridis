import type { DatasetPayload, StageParams } from '@/api/client';
import type { EditContext } from '@/utils/edit/types';

/**
 * Tudo o que uma execução enviou, para editar sua solução sobre os mesmos dados
 * mesmo que as tabelas tenham mudado.
 */
export interface SolveSnapshot {
  payload: DatasetPayload;
  /** Orçamentos e fatores de relaxação, na ordem das etapas */
  stages: StageParams[];
  noTimeLimit: boolean;
}

/**
 * Identifica uma execução e fica junto ao resultado: após recarregar, a
 * impressão digital diz se as tabelas ainda batem, e as configurações guardadas
 * servem à reotimização no lugar das atuais.
 */
export interface RunMeta {
  jobId: string;
  fingerprint: string;
  /** Orçamentos e fatores de relaxação, na ordem das etapas */
  stages: StageParams[];
  noTimeLimit: boolean;
}

/** Origem da solução editável: a última execução ou a última avaliação */
export type SnapshotSlot = 'solve' | 'eval';

// Estado de módulo: as páginas desmontam a cada troca de aba e o snapshot precisa
// sobreviver. Recarregar a página o perde; para isso existe a impressão digital.
const remembered = new Map<SnapshotSlot, { jobId: string; snapshot: SolveSnapshot }>();
let cachedContext: { fingerprint: string; context: EditContext } | null = null;

/** Guarda o que uma execução enviou, substituindo a anterior da mesma origem */
export function rememberSnapshot(slot: SnapshotSlot, jobId: string, snapshot: SolveSnapshot): void {
  remembered.set(slot, { jobId, snapshot });
}

/** O que `jobId` enviou, ou null se não foi a última da origem ou a página recarregou */
export function recallSnapshot(slot: SnapshotSlot, jobId: string): SolveSnapshot | null {
  const entry = remembered.get(slot);
  return entry?.jobId === jobId ? entry.snapshot : null;
}

/** O contexto já montado pela API para estes dados, se houver */
export function cachedEditContext(fingerprint: string): EditContext | null {
  return cachedContext?.fingerprint === fingerprint ? cachedContext.context : null;
}

/** Guarda o contexto de uma impressão digital, substituindo o anterior */
export function cacheEditContext(fingerprint: string, context: EditContext): void {
  cachedContext = { fingerprint, context };
}
