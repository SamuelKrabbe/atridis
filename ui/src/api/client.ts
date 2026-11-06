import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { failureText, readApiError, type ApiFailure } from '@/utils/apiError';
import {
  CLASS_COLUMNS, DISCIPLINE_COLUMNS, PREFERENCE_COLUMNS, PROFESSOR_COLUMNS,
} from '@/utils/sheetColumns';
import type { Class, Discipline, EligibilityMatrix, Preference, Professor } from '@/types';
import type { EditContext } from '@/utils/edit/types';
import type { SolveCommand } from '@/utils/solveJob';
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
 * As cinco planilhas, os limites e as categorias excluídas que todo endpoint
 * recebe. `useData()` já tem esse formato.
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
  /** Categorias que os objetivos ignoram; vazia mantém todos os professores */
  excludedCategories: string[];
}

/** Parâmetros de uma etapa lexicográfica */
export interface StageParams {
  /** Orçamento de tempo, em segundos */
  time: number;
  /** Fator de relaxação imposto às etapas seguintes; ignorado na última */
  relaxation: number;
}

/** Resposta de erro da API, com a falha que ela descreveu */
export class ApiError extends Error {
  readonly failure: ApiFailure;
  /** Status HTTP da resposta; ausente quando o erro não veio de uma */
  readonly status: number | undefined;

  constructor(failure: ApiFailure, status?: number) {
    super(failureText(failure));
    this.name = 'ApiError';
    this.failure = failure;
    this.status = status;
  }
}

/** `true` se o servidor não conhece a execução: ela expirou ou ele foi reiniciado */
export function isJobGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Os problemas de validação de um erro lançado, ou null quando a culpa não é
 * das planilhas (rede fora do ar, erro interno da API)
 */
export function validationProblems(error: unknown): ApiProblem[] | null {
  return error instanceof ApiError && error.failure.kind === 'validation'
    ? error.failure.problems
    : null;
}

async function failOn(res: Response): Promise<never> {
  throw new ApiError(await readApiError(res), res.status);
}

function toBlob(csv: string): Blob {
  return new Blob([csv], { type: 'text/csv' });
}

/** Nomes dos campos de formulário das planilhas na API */
const SHEET_FIELDS = ['professors', 'disciplines', 'classes', 'preferences', 'eligibility'] as const;

type SheetField = typeof SHEET_FIELDS[number];

/**
 * Uma requisição pronta: as planilhas em CSV e os limites em query string.
 * Guardada como texto para repetir ou comparar uma execução sem as tabelas.
 */
export interface DatasetPayload {
  sheets: Record<SheetField, string>;
  /** Query string dos limites e das categorias excluídas */
  bounds: string;
}

/** As tabelas atuais ou o payload guardado de uma requisição anterior */
export type DatasetSource = SolverDataset | DatasetPayload;

function isPayload(source: DatasetSource): source is DatasetPayload {
  return 'sheets' in source;
}

/** Serializa as tabelas atuais em um payload */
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
 * Hash curto de um payload, para saber se duas requisições levaram os mesmos
 * dados. Não é criptográfico: detecta tabelas defasadas, não adulteração.
 */
export function payloadFingerprint(payload: DatasetPayload): string {
  // cyrb53: duas faixas de 32 bits misturadas em 53.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const feed = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 2654435761);
      h2 = Math.imul(h2 ^ code, 1597334677);
    }
  };
  // O separador impede que o fim de uma planilha seja lido como o início da próxima.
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

/** Nomes de parâmetro que `build_data` lê na API */
function boundsParams(dataset: SolverDataset): URLSearchParams {
  return new URLSearchParams({
    default_max_TO: String(dataset.maxTeachingOverload),
    default_max_DELTA: String(dataset.maxImbalance),
    default_max_DR: String(dataset.maxDisciplineRepetition),
    default_max_PDS: String(dataset.maxPdsRepetition),
    // Separado por vírgulas: a string vazia significa "nenhuma".
    excluded_categories: dataset.excludedCategories.join(','),
  });
}

/**
 * Enfileira uma execução e devolve o id do job a consultar, não o resultado.
 * Lança ApiError se as planilhas forem rejeitadas.
 *
 * Com `noTimeLimit`, cada etapa vai até a otimalidade e os orçamentos são
 * ignorados. `fixed` é um CSV de solução só com as turmas fixadas; o
 * otimizador reotimiza o resto.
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
    // Sem limite de tempo os campos ficam desabilitados e podem estar vazios.
    if (!noTimeLimit) params.set(`max_time_obj${index + 1}`, String(stage.time));
    // Sem etapa seguinte, a última não tem fator de relaxação.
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
 * Lê o estado de um job. Lança ApiError para um job desconhecido, que é também
 * como um job expirado (TTL de 1 h) aparece.
 */
export async function fetchSolveStatus(jobId: string): Promise<SolveJobStatusResponse> {
  const res: Response = await fetch(`${SOLVE}/status/${jobId}`);
  if (res.status === 404) {
    throw new ApiError({
      kind: 'error',
      message: 'Esta execução não está mais disponível: ela expirou ou o servidor foi '
        + 'reiniciado. Execute o otimizador novamente.',
    }, 404);
  }
  if (!res.ok) await failOn(res);
  return res.json();
}

// Texto de FINISHED_JOB em api/app.py: é a única forma de separar este 409 dos demais.
const FINISHED_JOB_MESSAGE = 'Esta execução já terminou e não aceita mais comandos.';

/**
 * Envia um comando a uma execução. Passa em silêncio o 409 de uma execução que
 * terminou sozinha antes de o pedido chegar; qualquer outra recusa lança.
 */
export async function commandSolve(jobId: string, command: SolveCommand): Promise<void> {
  const res: Response = await fetch(`${SOLVE}/${jobId}/${command}`, { method: 'POST' });
  if (res.ok) return;
  if (res.status === 409) {
    const failure: ApiFailure = await readApiError(res.clone());
    if (failure.kind === 'error' && failure.message === FINISHED_JOB_MESSAGE) return;
  }
  await failOn(res);
}

/** O que a renovação do prazo revelou sobre a execução */
export type WatchOutcome = 'live' | 'finished' | 'gone';

/**
 * Renova o prazo de acompanhamento da execução. Nunca lança: uma renovação que
 * falhou conta como `live`, pois a próxima compensa.
 */
export async function watchSolve(jobId: string): Promise<WatchOutcome> {
  try {
    const res: Response = await fetch(`${SOLVE}/${jobId}/watch`, { method: 'POST' });
    if (res.status === 404) return 'gone';
    if (res.status === 409) return 'finished';
    return 'live';
  } catch {
    return 'live';
  }
}

/** Avalia uma solução enviada. Lança ApiError se a API rejeitar a entrada. */
export async function evaluateSolution(
  source: DatasetSource,
  solution: File,
): Promise<EvaluationResponse> {
  const payload: DatasetPayload = toPayload(source);
  const form: FormData = payloadFormData(payload);
  form.append('solution', solution);

  const res: Response = await fetch(`${EVALUATE}?${payload.bounds}`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) await failOn(res);
  return res.json();
}

/** Compara as soluções enviadas. Lança ApiError se a API rejeitar a entrada. */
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
 * A instância como o editor de soluções a usa: os limites de cada professor e
 * os W_cp positivos de cada turma. Lança ApiError se as planilhas forem rejeitadas.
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
