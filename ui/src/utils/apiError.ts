import type {
  ApiProblem, FastApiErrorDetail, FastApiErrorResponse
} from '@/types/solver';

/** Falha com problemas para saltar, ou só uma mensagem */
export type ApiFailure =
  | { kind: 'validation'; problems: ApiProblem[] }
  | { kind: 'error'; message: string };

const STATUS_MESSAGES: Record<number, string> = {
  400: 'A requisição foi recusada por estar malformada. Verifique os arquivos enviados e tente novamente.',
  404: 'O servidor do Atridis não encontrou o endereço pedido. O serviço pode estar em uma versão antiga.',
  408: 'O otimizador esgotou o tempo antes de encontrar uma solução. Aumente o tempo máximo das etapas.',
  409: 'O otimizador ficou em estado inconsistente e não pôde concluir esta execução. Tente novamente.',
  413: 'Os dados enviados são grandes demais para o servidor aceitar.',
  429: 'Execuções demais ao mesmo tempo. Aguarde as atuais terminarem e tente novamente.',
  500: 'Erro inesperado no servidor. Tente novamente; se o erro continuar, informe o responsável pelo Atridis.',
  502: 'O servidor do Atridis está fora do ar. Tente novamente em alguns minutos; se continuar, informe o responsável pelo Atridis.',
  503: 'O servidor do Atridis está indisponível no momento. Tente novamente em alguns minutos.',
  504: 'O servidor demorou demais para responder e a requisição expirou.',
};

function statusMessage(status: number, statusText: string): string {
  return STATUS_MESSAGES[status] ?? `Resposta inesperada do servidor (HTTP ${status} ${statusText}).`;
}

/** Normaliza um problema, ou uma mensagem solta, em `ApiProblem` */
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
 * Converte uma resposta de erro em problemas ou em uma mensagem, para todo
 * formato de `detail` do FastAPI.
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
    // Sem destino de salto, p. ex. otimizador em estado inválido
    if ('message' in detail && typeof detail.message === 'string') {
      return { kind: 'error', message: detail.message };
    }
  }

  if (Array.isArray(detail)) {
    return {
      kind: 'validation',
      problems: asProblems([
        'A requisição tem parâmetros inválidos ou ausentes. Confira os limites e os tempos da '
        + 'configuração do otimizador.',
      ]),
    };
  }

  if (typeof detail === 'string' && detail.trim()) {
    // A string genérica do servidor; a mensagem por status diz mais.
    if (detail === 'Erro interno do servidor.') {
      return { kind: 'error', message: statusMessage(res.status, res.statusText) };
    }
    return { kind: 'error', message: detail };
  }

  return { kind: 'error', message: statusMessage(res.status, res.statusText) };
}

/** Resumo da falha em uma linha, para um toast ou um Error lançado */
export function failureText(failure: ApiFailure): string {
  return failure.kind === 'validation'
    ? failure.problems.map(problem => problem.message).join('; ')
    : failure.message;
}

/** Descreve um erro de fetch, tratando à parte o servidor fora do ar */
export function describeException(e: unknown): string {
  if (e instanceof TypeError) {
    return 'Não foi possível conectar ao servidor do Atridis. Verifique sua conexão e se o '
      + 'indicador no cabeçalho mostra "Servidor disponível".';
  }
  return e instanceof Error ? e.message : String(e);
}
