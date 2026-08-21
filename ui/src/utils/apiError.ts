import type { FastApiErrorDetail, FastApiErrorResponse } from '@/types/solver';

export type ApiFailure =
  | { kind: 'validation'; errors: string[] }
  | { kind: 'error'; message: string };

const STATUS_MESSAGES: Record<number, string> = {
  400: 'The request was rejected as malformed. Check the uploaded files and try again.',
  404: 'The API endpoint was not found. The backend may be running an older version.',
  408: 'The solver ran out of time before finding a solution. Raise Solver Max Time or relax '
    + 'the constraint bounds.',
  409: 'The solver was left in an inconsistent state and could not finish this run. Try again.',
  413: 'The uploaded data is too large for the API to accept.',
  429: 'Too many runs at once. Wait for the current ones to finish and try again.',
  500: 'The API hit an internal error while processing the data. Check that every table is '
    + 'filled in and that the uploaded CSVs match the expected columns.',
  502: 'The API is unreachable (bad gateway). Check that the backend container is running.',
  503: 'The API is unavailable. Check that the backend container is running.',
  504: 'The API took too long to respond and the request timed out.',
};

function statusMessage(status: number, statusText: string): string {
  return STATUS_MESSAGES[status] ?? `Unexpected API response (HTTP ${status} ${statusText}).`;
}

/**
 * Turns a non-OK Response into either a list of user-facing validation messages or a single
 * explanatory error string. Every shape FastAPI can put in `detail` is handled here so the
 * pages never surface a bare status code.
 */
export async function readApiError(res: Response): Promise<ApiFailure> {
  let payload: FastApiErrorResponse;
  try {
    payload = await res.json();
  } catch {
    return { kind: 'error', message: statusMessage(res.status, res.statusText) };
  }

  const detail: FastApiErrorDetail | undefined = payload?.detail;

  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    if ('errors' in detail && Array.isArray(detail.errors)) {
      return { kind: 'validation', errors: detail.errors };
    }
    if ('details' in detail && typeof detail.details === 'string') {
      return { kind: 'validation', errors: detail.details.split('\n').filter(Boolean) };
    }
    if ('message' in detail && typeof detail.message === 'string') {
      return { kind: 'error', message: detail.message };
    }
  }

  if (Array.isArray(detail)) {
    return {
      kind: 'validation',
      errors: detail.map(err => `${err.loc.join(' -> ')}: ${err.msg}`),
    };
  }

  if (typeof detail === 'string' && detail.trim()) {
    // The API returns this generic string for anything it did not anticipate; the status-based
    // message says more about what the user can do next.
    if (detail === 'Internal server error.') {
      return { kind: 'error', message: statusMessage(res.status, res.statusText) };
    }
    return { kind: 'error', message: detail };
  }

  return { kind: 'error', message: statusMessage(res.status, res.statusText) };
}

/** Describes a thrown value from a fetch call, naming the offline-API case explicitly. */
export function describeException(e: unknown): string {
  if (e instanceof TypeError) {
    return 'Could not reach the API. Check that the backend is running and that the API status '
      + 'indicator in the header reads "API Online".';
  }
  return e instanceof Error ? e.message : String(e);
}
