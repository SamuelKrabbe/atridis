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
}

function key(jobId: string): string {
  return `edit_draft_${jobId}`;
}

// Stored apart from the draft: the setup page reads it on every render, and
// the draft carries the whole undo stack.
function summaryKey(jobId: string): string {
  return `edit_draft_summary_${jobId}`;
}

function isClassIds(value: unknown, classCount: number): boolean {
  return Array.isArray(value)
    && value.every(id => Number.isInteger(id) && id >= 0 && id < classCount);
}

// `pinned` and `unpinned` may be absent: drafts saved before ops recorded
// their pins still load, and their ops undo with no pin change.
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

/** What `readDraft` found */
export interface DraftRead {
  /** Null when there is no draft, or it was discarded */
  draft: Draft | null;
  /** A saved draft did not fit this instance and was deleted; the user should be told */
  discarded: boolean;
}

/**
 * The saved draft, if it fits this instance. A draft that cannot be read is
 * discarded rather than trusted, since a bad index would corrupt every figure
 * on screen, and `discarded` says so for the caller to tell the user.
 */
export function readDraft(
  jobId: string, classCount: number, aliases: ReadonlySet<string>,
): DraftRead {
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
      && draft.assign.every(alias => aliases.has(alias))
      && Array.isArray(draft.past) && draft.past.every(op => isOp(op, classCount, aliases))
      && Array.isArray(draft.future) && draft.future.every(op => isOp(op, classCount, aliases))
      && isClassIds(draft.pins, classCount);
    if (!valid) throw new Error('The saved draft does not match the instance.');
    return { draft: draft as Draft, discarded: false };
  } catch (error) {
    console.error('Discarding an unreadable solution draft:', error);
    discardDraft(jobId);
    return { draft: null, discarded: true };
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

/** Deletes the run's draft; a storage error is logged, not thrown */
export function discardDraft(jobId: string): void {
  try {
    sessionStorage.removeItem(key(jobId));
    sessionStorage.removeItem(summaryKey(jobId));
  } catch (error) {
    console.error('Error discarding the solution draft:', error);
  }
}

/** The saved draft as a page without the model can read it */
export interface DraftSummary {
  /** Classes off their original professor; 0 for a draft of pins or undone steps only */
  changed: number;
}

/**
 * The saved draft's summary, or null when there is no work to lose: no pin,
 * and nothing to undo or redo. Reads only the summary, never the draft.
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
