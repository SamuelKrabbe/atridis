import type {
  ApiProblem, FastApiErrorDetail, FastApiErrorResponse
} from '@/types/solver';

/** A failure with problems to jump to, or one with only a message */
export type ApiFailure =
  | { kind: 'validation'; problems: ApiProblem[] }
  | { kind: 'error'; message: string };

const STATUS_MESSAGES: Record<number, string> = {
  400: 'A requisição foi recusada por estar malformada. Verifique os arquivos enviados e tente novamente.',
  404: 'O endereço da API não foi encontrado. O serviço pode estar em uma versão antiga.',
  408: 'O otimizador esgotou o tempo antes de encontrar uma solução. Aumente o tempo máximo do '
    + 'otimizador ou relaxe os limites das restrições.',
  409: 'O otimizador ficou em estado inconsistente e não pôde concluir esta execução. Tente novamente.',
  413: 'Os dados enviados são grandes demais para a API aceitar.',
  429: 'Execuções demais ao mesmo tempo. Aguarde as atuais terminarem e tente novamente.',
  500: 'A API encontrou um erro interno ao processar os dados. Verifique se todas as tabelas '
    + 'estão preenchidas e se os CSVs enviados têm as colunas esperadas.',
  502: 'A API está inacessível (bad gateway). Verifique se o contêiner do serviço está em execução.',
  503: 'A API está indisponível. Verifique se o contêiner do serviço está em execução.',
  504: 'A API demorou demais para responder e a requisição expirou.',
};

function statusMessage(status: number, statusText: string): string {
  return STATUS_MESSAGES[status] ?? `Resposta inesperada da API (HTTP ${status} ${statusText}).`;
}

/** Reads a problem, or a bare message with nowhere to jump to, as a problem. */
export function asProblem(value: ApiProblem | string): ApiProblem {
  if (typeof value === 'string') {
    return { code: '', problem: value, fix: null, message: value, targets: [] };
  }
  return {
    code: value.code ?? '',
    problem: value.problem ?? value.message ?? '',
    fix: value.fix ?? null,
    message: value.message ?? value.problem ?? '',
    targets: Array.isArray(value.targets) ? value.targets : [],
  };
}

export function asProblems(values: (ApiProblem | string)[]): ApiProblem[] {
  return values.map(asProblem);
}

/**
 * Turns a non-OK Response into problems or one message, covering every shape FastAPI puts
 * in `detail`.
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
    if ('errors' in detail && Array.isArray(detail.errors) && detail.errors.length > 0) {
      return { kind: 'validation', problems: asProblems(detail.errors) };
    }
    // Nowhere to send the user, e.g. a solver left in a bad state
    if ('message' in detail && typeof detail.message === 'string') {
      return { kind: 'error', message: detail.message };
    }
  }

  if (Array.isArray(detail)) {
    const fields = detail.map(err => String(err.loc?.at(-1) ?? '?'));
    return {
      kind: 'validation',
      problems: asProblems([`Parâmetros inválidos: ${fields.join(', ')}`]),
    };
  }

  if (typeof detail === 'string' && detail.trim()) {
    // The API's catch-all string; the status-based message says more.
    if (detail === 'Erro interno do servidor.') {
      return { kind: 'error', message: statusMessage(res.status, res.statusText) };
    }
    return { kind: 'error', message: detail };
  }

  return { kind: 'error', message: statusMessage(res.status, res.statusText) };
}

/** The one-line summary of a failure, for a toast or a thrown Error */
export function failureText(failure: ApiFailure): string {
  return failure.kind === 'validation'
    ? failure.problems.map(problem => problem.message).join('; ')
    : failure.message;
}

/** Describes a thrown value from a fetch call, naming the offline-API case explicitly. */
export function describeException(e: unknown): string {
  if (e instanceof TypeError) {
    return 'Não foi possível falar com a API. Verifique se o serviço está em execução e se o '
      + 'indicador de status no cabeçalho mostra "API disponível".';
  }
  return e instanceof Error ? e.message : String(e);
}
