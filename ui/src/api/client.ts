import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { failureText, readApiError, type ApiFailure } from '@/utils/apiError';
import {
  CLASS_COLUMNS, DISCIPLINE_COLUMNS, PREFERENCE_COLUMNS, PROFESSOR_COLUMNS,
} from '@/utils/sheetColumns';
import type { Class, Discipline, EligibilityMatrix, Preference, Professor } from '@/types';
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

/** The five sheets, re-serialized from the tables the user has been editing */
function datasetFormData(dataset: SolverDataset): FormData {
  const { professors, disciplines, classes, preferences, eligibility } = dataset;
  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);

  const form = new FormData();
  form.append('professors', toBlob(toCSV<Professor>(professors, PROFESSOR_COLUMNS)), 'professors.csv');
  form.append('disciplines', toBlob(toCSV<Discipline>(disciplines, DISCIPLINE_COLUMNS)), 'disciplines.csv');
  form.append('classes', toBlob(toCSV<Class>(classes, CLASS_COLUMNS)), 'classes.csv');
  form.append('preferences', toBlob(toCSV<Preference>(preferences, PREFERENCE_COLUMNS)), 'preferences.csv');
  form.append(
    'eligibility',
    toBlob(buildEligibilityCSV(eligibility, profKeys, discKeys)),
    'eligibility.csv',
  );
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
 * but ignored.
 */
export async function submitSolve(
  dataset: SolverDataset,
  stages: StageParams[],
  noTimeLimit: boolean = false,
): Promise<SolveSubmitResponse> {
  const params: URLSearchParams = boundsParams(dataset);
  params.set('no_time_limit', String(noTimeLimit));
  stages.forEach((stage, index) => {
    params.set(`max_time_obj${index + 1}`, String(stage.time));
    // The last stage has nothing after it to relax against.
    if (index < stages.length - 1) {
      params.set(`relax_obj${index + 1}`, String(stage.relaxation));
    }
  });

  const res: Response = await fetch(`${SOLVE}?${params.toString()}`, {
    method: 'POST',
    body: datasetFormData(dataset),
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
  const form: FormData = datasetFormData(dataset);
  form.append('solution', solution);

  const res: Response = await fetch(`${EVALUATE}?${boundsParams(dataset).toString()}`, {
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
  const form: FormData = datasetFormData(dataset);
  solutions.forEach((file: File) => form.append('solutions', file));

  const res: Response = await fetch(`${COMPARE}?${boundsParams(dataset).toString()}`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) await failOn(res);
  return res.json();
}
