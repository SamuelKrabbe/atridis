import type { DatasetPayload, StageParams } from '@/api/client';
import type { EditContext } from '@/utils/edit/types';

/**
 * Everything a solve was sent, kept so its solution can be edited against the
 * data it was solved on, however the tables have changed since.
 */
export interface SolveSnapshot {
  payload: DatasetPayload;
  /** Budgets and relaxation factors, in stage order */
  stages: StageParams[];
  noTimeLimit: boolean;
}

/**
 * Identifies a run: its job id, and a fingerprint of the data it was sent. Both
 * are stored beside the result, which is what lets the editor tell after a
 * reload whether the tables still match. The settings it ran with are tiny and
 * ride along, so a reoptimization after a reload uses them, not today's.
 */
export interface RunMeta {
  jobId: string;
  fingerprint: string;
  /** Budgets and relaxation factors, in stage order */
  stages: StageParams[];
  noTimeLimit: boolean;
}

// Module state, not React state: Solver Setup unmounts on every tab switch and
// the snapshot must outlive it. A reload loses it, which is what the
// fingerprint is for. Only the latest run is kept: a new solve discards its draft.
let remembered: { jobId: string; snapshot: SolveSnapshot } | null = null;
let cachedContext: { fingerprint: string; context: EditContext } | null = null;

/** Keeps what a run was sent, replacing any earlier run's */
export function rememberSnapshot(jobId: string, snapshot: SolveSnapshot): void {
  remembered = { jobId, snapshot };
}

/** What `jobId` was sent, or null when it was not the latest run or the page reloaded */
export function recallSnapshot(jobId: string): SolveSnapshot | null {
  return remembered?.jobId === jobId ? remembered.snapshot : null;
}

/** The context the API built for this data, to spare reopening a round trip */
export function cachedEditContext(fingerprint: string): EditContext | null {
  return cachedContext?.fingerprint === fingerprint ? cachedContext.context : null;
}

/** Keeps one context, replacing any other: data with another fingerprint gets a fresh one */
export function cacheEditContext(fingerprint: string, context: EditContext): void {
  cachedContext = { fingerprint, context };
}
