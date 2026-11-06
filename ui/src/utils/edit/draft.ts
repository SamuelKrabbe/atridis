import { changedIds, type History, type Op } from '@/utils/edit/history';

/**
 * As edições de uma solução, sem a solução original, que volta do resultado.
 * Fica no sessionStorage sob o job id: vive e morre com a aba e a execução.
 */
export interface Draft {
  assign: string[];
  past: Op[];
  future: Op[];
  pins: number[];
}

function key(jobId: string): string {
  return `edit_draft_${jobId}`;
}

// Separado do rascunho: `SolverSetupPage` lê o resumo a cada renderização, e o rascunho
// carrega a pilha de desfazer inteira.
function summaryKey(jobId: string): string {
  return `edit_draft_summary_${jobId}`;
}

function isClassIds(value: unknown, classCount: number): boolean {
  return Array.isArray(value)
    && value.every(id => Number.isInteger(id) && id >= 0 && id < classCount);
}

// `pinned` e `unpinned` faltam em rascunhos antigos; essas ops desfazem sem mexer nos pins.
function isOp(value: unknown, classCount: number, aliases: ReadonlySet<string>): value is Op {
  if (typeof value !== 'object' || value === null) return false;
  const op = value as Partial<Op>;
  return typeof op.label === 'string' && Array.isArray(op.changes) && op.changes.every(
    c => Number.isInteger(c?.cls) && c.cls >= 0 && c.cls < classCount
      && aliases.has(c.from) && aliases.has(c.to),
  )
    && (op.pinned === undefined || isClassIds(op.pinned, classCount))
    && (op.unpinned === undefined || isClassIds(op.unpinned, classCount));
}

/** O resultado de `readDraft` */
export interface DraftRead {
  /** Null quando não há rascunho ou ele foi descartado */
  draft: Draft | null;
  /** `true` se um rascunho inválido para esta instância foi apagado; avise o usuário */
  discarded: boolean;
}

/**
 * O rascunho salvo, se valer para esta instância. Um rascunho inválido é
 * apagado, pois um índice errado corromperia todos os valores na tela. `weights` traz o
 * W_cp positivo de cada turma por alias: uma atribuição fora dele nunca saiu do editor.
 */
export function readDraft(
  jobId: string, weights: readonly Readonly<Record<string, number>>[], aliases: ReadonlySet<string>,
): DraftRead {
  const classCount = weights.length;
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(key(jobId));
  } catch (error) {
    console.error('Error reading the solution draft:', error);
    return { draft: null, discarded: false };
  }
  if (raw === null) return { draft: null, discarded: false };
  try {
    const draft = JSON.parse(raw) as Partial<Draft>;
    const valid = Array.isArray(draft.assign) && draft.assign.length === classCount
      && draft.assign.every((alias, cls) => aliases.has(alias) && (weights[cls][alias] ?? 0) > 0)
      && Array.isArray(draft.past) && draft.past.every(op => isOp(op, classCount, aliases))
      && Array.isArray(draft.future) && draft.future.every(op => isOp(op, classCount, aliases))
      && isClassIds(draft.pins, classCount) && new Set(draft.pins).size === draft.pins?.length;
    if (!valid) throw new Error('The saved draft does not match the instance.');
    return { draft: draft as Draft, discarded: false };
  } catch (error) {
    console.error('Discarding an unreadable solution draft:', error);
    discardDraft(jobId);
    return { draft: null, discarded: true };
  }
}

/**
 * Salva o rascunho, ou o apaga quando não há nada a guardar. Retorna false se o
 * navegador recusou a gravação.
 */
export function saveDraft(jobId: string, history: History): boolean {
  const empty = !history.past.length && !history.future.length && !history.pins.length;
  try {
    if (empty) {
      sessionStorage.removeItem(key(jobId));
      sessionStorage.removeItem(summaryKey(jobId));
      return true;
    }
    const draft: Draft = {
      assign: history.assign,
      past: history.past,
      future: history.future,
      pins: history.pins,
    };
    const summary: DraftSummary = {
      changed: changedIds(history.assign, history.original).length,
    };
    sessionStorage.setItem(key(jobId), JSON.stringify(draft));
    sessionStorage.setItem(summaryKey(jobId), JSON.stringify(summary));
    return true;
  } catch (error) {
    console.error('Error saving the solution draft:', error);
    return false;
  }
}

/** Apaga o rascunho da execução; um erro de armazenamento é registrado, não lançado */
export function discardDraft(jobId: string): void {
  try {
    sessionStorage.removeItem(key(jobId));
    sessionStorage.removeItem(summaryKey(jobId));
  } catch (error) {
    console.error('Error discarding the solution draft:', error);
  }
}

/** O que uma página sem o modelo lê do rascunho */
export interface DraftSummary {
  /** Turmas fora do professor original; 0 num rascunho só de pins ou de passos desfeitos */
  changed: number;
}

/**
 * O resumo do rascunho, ou null quando não há trabalho a perder. Lê só o
 * resumo, nunca o rascunho.
 */
export function draftSummary(jobId: string | null): DraftSummary | null {
  if (jobId === null) return null;
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(summaryKey(jobId));
  } catch (error) {
    console.error('Error reading the solution draft summary:', error);
    return null;
  }
  if (raw === null) return null;
  try {
    const summary = JSON.parse(raw) as Partial<DraftSummary>;
    return { changed: typeof summary.changed === 'number' ? summary.changed : 0 };
  } catch (error) {
    console.error('Error reading the solution draft summary:', error);
    return null;
  }
}
