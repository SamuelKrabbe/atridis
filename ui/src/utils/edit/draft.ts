import { changedIds, type History, type Op } from '@/utils/edit/history';

/**
 * What survives leaving the editor: the edits, not the solution they started
 * from, which comes back from the result. Keyed by the solve's job id in
 * sessionStorage, so a draft lives and dies with the tab and the run it edits.
 */
export interface Draft {
  assign: string[];
  past: Op[];
  future: Op[];
  pins: number[];
  /** Classes off their original professor, so the entry button can say so without the model */
  changed: number;
}

function key(jobId: string): string {
  return `edit_draft_${jobId}`;
}

function isOp(value: unknown, classCount: number, aliases: ReadonlySet<string>): value is Op {
  if (typeof value !== 'object' || value === null) return false;
  const op = value as Partial<Op>;
  return typeof op.label === 'string' && Array.isArray(op.changes) && op.changes.every(
    c => Number.isInteger(c?.cls) && c.cls >= 0 && c.cls < classCount
      && aliases.has(c.from) && aliases.has(c.to),
  );
}

/**
 * The saved draft, or null when there is none or it does not fit this
 * instance. A draft that cannot be read is discarded loudly rather than
 * trusted: a bad index would corrupt every figure on screen.
 */
export function loadDraft(
  jobId: string, classCount: number, aliases: ReadonlySet<string>,
): Draft | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(key(jobId));
  } catch (error) {
    console.error('Error reading the solution draft:', error);
    return null;
  }
  if (raw === null) return null;
  try {
    const draft = JSON.parse(raw) as Partial<Draft>;
    const valid = Array.isArray(draft.assign) && draft.assign.length === classCount
      && draft.assign.every(alias => aliases.has(alias))
      && Array.isArray(draft.past) && draft.past.every(op => isOp(op, classCount, aliases))
      && Array.isArray(draft.future) && draft.future.every(op => isOp(op, classCount, aliases))
      && Array.isArray(draft.pins)
      && draft.pins.every(id => Number.isInteger(id) && id >= 0 && id < classCount);
    if (!valid) throw new Error('The saved draft does not match the instance.');
    return draft as Draft;
  } catch (error) {
    console.error('Discarding an unreadable solution draft:', error);
    discardDraft(jobId);
    return null;
  }
}

/**
 * Saves the draft, or clears it when nothing was done. Returns false when the
 * browser refused the write, so the caller can say the draft is not kept.
 */
export function saveDraft(jobId: string, history: History): boolean {
  const empty = !history.past.length && !history.future.length && !history.pins.length;
  try {
    if (empty) {
      sessionStorage.removeItem(key(jobId));
      return true;
    }
    const draft: Draft = {
      assign: history.assign,
      past: history.past,
      future: history.future,
      pins: history.pins,
      changed: changedIds(history.assign, history.original).length,
    };
    sessionStorage.setItem(key(jobId), JSON.stringify(draft));
    return true;
  } catch (error) {
    console.error('Error saving the solution draft:', error);
    return false;
  }
}

export function discardDraft(jobId: string): void {
  try {
    sessionStorage.removeItem(key(jobId));
  } catch (error) {
    console.error('Error discarding the solution draft:', error);
  }
}

/** Classes the saved draft moves off the original; 0 with no draft */
export function draftChangeCount(jobId: string | null): number {
  if (jobId === null) return 0;
  try {
    const raw = sessionStorage.getItem(key(jobId));
    const changed = raw === null ? 0 : (JSON.parse(raw) as Partial<Draft>).changed;
    return typeof changed === 'number' ? changed : 0;
  } catch (error) {
    console.error('Error reading the solution draft:', error);
    return 0;
  }
}
