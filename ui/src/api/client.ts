import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { failureText, readApiError, type ApiFailure } from '@/utils/apiError';
import {
  CLASS_COLUMNS, DISCIPLINE_COLUMNS, PREFERENCE_COLUMNS, PROFESSOR_COLUMNS,
} from '@/utils/sheetColumns';
import type { Class, Discipline, EligibilityMatrix, Preference, Professor } from '@/types';
import type { EditContext } from '@/utils/edit/types';
import type {
  ApiProblem,
  ComparisonResponse,
  EvaluationResponse,
  SolveJobStatusResponse,
  SolveSubmitResponse,
} from '@/types/solver';

const SOLVE = '/api/solve';
const EVALUATE = '/api/evaluate';
const COMPARE = '/api/compare';
const EDIT_CONTEXT = '/api/edit/context';

/**
 * The five base sheets, the constraint bounds and the excluded professor
 * categories, which every endpoint is sent.
 * `useData()` satisfies this as-is.
 */
export interface SolverDataset {
  professors: Professor[];
  disciplines: Discipline[];
  classes: Class[];
  preferences: Preference[];
  eligibility: EligibilityMatrix;
  maxTeachingOverload: number;
  maxImbalance: number;
  maxDisciplineRepetition: number;
  maxPdsRepetition: number;
  /** Category codes the objectives leave out; an empty list leaves every professor in. */
  excludedCategories: string[];
}

/** One lexicographic stage's controls, in the order the solver runs them */
export interface StageParams {
  /** Seconds budgeted for this stage */
  time: number;
  /** How far later stages may move its result. Ignored on the last stage. */
  relaxation: number;
}

/** A non-OK API response, carrying whatever the API said was wrong */
export class ApiError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super(failureText(failure));
    this.name = 'ApiError';
    this.failure = failure;
  }
}

/**
 * The problems behind a thrown value, or null when it is not a failure the
 * sheets explain — a network drop, or an API error with nowhere to jump to
 */
export function validationProblems(error: unknown): ApiProblem[] | null {
  return error instanceof ApiError && error.failure.kind === 'validation'
    ? error.failure.problems
    : null;
}

async function failOn(res: Response): Promise<never> {
  throw new ApiError(await readApiError(res));
}

function toBlob(csv: string): Blob {
  return new Blob([csv], { type: 'text/csv' });
}

/** The sheets a request carries, named as the API's form fields name them */
const SHEET_FIELDS = ['professors', 'disciplines', 'classes', 'preferences', 'eligibility'] as const;

type SheetField = typeof SHEET_FIELDS[number];

/**
 * The five sheets as CSV text plus the bounds as a query string: exactly what a
 * request carries. Kept as text so a run can be replayed, or compared with a
 * later one, without the tables it came from.
 */
export interface DatasetPayload {
  sheets: Record<SheetField, string>;
  /** Query string of the bounds and excluded categories */
  bounds: string;
}

/** What an endpoint is sent: the live tables, or a payload kept from an earlier request */
export type DatasetSource = SolverDataset | DatasetPayload;

function isPayload(source: DatasetSource): source is DatasetPayload {
  return 'sheets' in source;
}

/** The five sheets, re-serialized from the tables the user has been editing */
export function serializeDataset(dataset: SolverDataset): DatasetPayload {
  const { professors, disciplines, classes, preferences, eligibility } = dataset;
  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);

  return {
    sheets: {
      professors: toCSV<Professor>(professors, PROFESSOR_COLUMNS),
      disciplines: toCSV<Discipline>(disciplines, DISCIPLINE_COLUMNS),
      classes: toCSV<Class>(classes, CLASS_COLUMNS),
      preferences: toCSV<Preference>(preferences, PREFERENCE_COLUMNS),
      eligibility: buildEligibilityCSV(eligibility, profKeys, discKeys),
    },
    bounds: boundsParams(dataset).toString(),
  };
}

function toPayload(source: DatasetSource): DatasetPayload {
  return isPayload(source) ? source : serializeDataset(source);
}

/**
 * A short hash of a payload, to tell whether two requests carried the same
 * data. Not cryptographic: it guards against stale tables, not against anyone.
 */
export function payloadFingerprint(payload: DatasetPayload): string {
  // cyrb53: two 32-bit lanes mixed into 53 bits.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const feed = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 2654435761);
      h2 = Math.imul(h2 ^ code, 1597334677);
    }
  };
  // The separator keeps a sheet's tail from being read as the next sheet's head.
  for (const field of SHEET_FIELDS) feed(`${field}\u0000${payload.sheets[field]}\u0000`);
  feed(payload.bounds);
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function payloadFormData(payload: DatasetPayload): FormData {
  const form = new FormData();
  for (const field of SHEET_FIELDS) {
    form.append(field, toBlob(payload.sheets[field]), `${field}.csv`);
  }
  return form;
}

/** The bounds and excluded categories, under the names build_data reads them by */
function boundsParams(dataset: SolverDataset): URLSearchParams {
  return new URLSearchParams({
    default_max_TO: String(dataset.maxTeachingOverload),
    default_max_DELTA: String(dataset.maxImbalance),
    default_max_DR: String(dataset.maxDisciplineRepetition),
    default_max_PDS: String(dataset.maxPdsRepetition),
    // Comma-separated, so an empty string can say "none".
    excluded_categories: dataset.excludedCategories.join(','),
  });
}

/**
 * Queues a solve, answering with the job id to poll rather than a result: the
 * run outlives the request. Throws an ApiError if the sheets are rejected.
 *
 * `noTimeLimit` runs each objective to optimality; the budgets are still sent
 * but ignored. `fixed` is a solution CSV holding only the classes the solver
 * must leave where they are; it re-optimizes the rest.
 */
export async function submitSolve(
  source: DatasetSource,
  stages: StageParams[],
  noTimeLimit: boolean = false,
  fixed?: string,
): Promise<SolveSubmitResponse> {
  const payload: DatasetPayload = toPayload(source);
  const params: URLSearchParams = new URLSearchParams(payload.bounds);
  params.set('no_time_limit', String(noTimeLimit));
  stages.forEach((stage, index) => {
    params.set(`max_time_obj${index + 1}`, String(stage.time));
    // The last stage has nothing after it to relax against.
    if (index < stages.length - 1) {
      params.set(`relax_obj${index + 1}`, String(stage.relaxation));
    }
  });

  const form: FormData = payloadFormData(payload);
  if (fixed !== undefined) form.append('fixed', toBlob(fixed), 'turmas_fixadas.csv');

  const res: Response = await fetch(`${SOLVE}?${params.toString()}`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) await failOn(res);
  return res.json();
}

/**
 * Reads a queued or running job. Throws an ApiError when the job is unknown,
 * which after its hour-long TTL is also how an expired one reads.
 */
export async function fetchSolveStatus(jobId: string): Promise<SolveJobStatusResponse> {
  const res: Response = await fetch(`${SOLVE}/status/${jobId}`);
  if (res.status === 404) {
    throw new ApiError({
      kind: 'error',
      message: 'Esta execução não é mais acompanhada pela API — ela expirou ou o serviço '
        + 'foi reiniciado. Execute o otimizador novamente.',
    });
  }
  if (!res.ok) await failOn(res);
  return res.json();
}

/**
 * Asks a running solve to end its current stage, or the whole run.
 *
 * A 409 passes silently: the run finished on its own between the click and the
 * request, which is the outcome the command asked for. Anything else throws an
 * ApiError.
 */
export async function commandSolve(jobId: string, command: 'skip' | 'abort'): Promise<void> {
  const res: Response = await fetch(`${SOLVE}/${jobId}/${command}`, { method: 'POST' });
  if (!res.ok && res.status !== 409) await failOn(res);
}

/**
 * Tells the API someone is still waiting on this solve, so it keeps running.
 *
 * Never throws: a lease that fails to renew costs the run nothing until the
 * next attempt, and there is no page waiting on this call to report to.
 */
export async function watchSolve(jobId: string): Promise<void> {
  try {
    await fetch(`${SOLVE}/${jobId}/watch`, { method: 'POST' });
  } catch {
    return;
  }
}

/**
 * Scores one uploaded solution against the sheets. Throws an ApiError if either
 * the sheets or the solution file are rejected.
 */
export async function evaluateSolution(
  dataset: SolverDataset,
  solution: File,
): Promise<EvaluationResponse> {
  const payload: DatasetPayload = serializeDataset(dataset);
  const form: FormData = payloadFormData(payload);
  form.append('solution', solution);

  const res: Response = await fetch(`${EVALUATE}?${payload.bounds}`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) await failOn(res);
  return res.json();
}

/**
 * Benchmarks two or more uploaded solutions against each other. Throws an
 * ApiError if the sheets or any solution file are rejected.
 */
export async function compareSolutions(
  dataset: SolverDataset,
  solutions: File[],
): Promise<ComparisonResponse> {
  const payload: DatasetPayload = serializeDataset(dataset);
  const form: FormData = payloadFormData(payload);
  solutions.forEach((file: File) => form.append('solutions', file));

  const res: Response = await fetch(`${COMPARE}?${payload.bounds}`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) await failOn(res);
  return res.json();
}

/**
 * The instance as the solution editor needs it: every bound by professor and
 * the weight of each class for each professor who may take it. Throws an
 * ApiError if the sheets are rejected.
 */
export async function fetchEditContext(source: DatasetSource): Promise<EditContext> {
  const payload: DatasetPayload = toPayload(source);

  const res: Response = await fetch(`${EDIT_CONTEXT}?${payload.bounds}`, {
    method: 'POST',
    body: payloadFormData(payload),
  });
  if (!res.ok) await failOn(res);
  return res.json();
}
