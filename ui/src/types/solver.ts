export type Content = string | Record<string, unknown>[];

export type SolverResponse = {
  status: string;
  /**
   * Status do CP-SAT por etapa, com chaves "1".."4". `status` só é OPTIMAL se
   * toda etapa provou otimalidade.
   */
  objective_statuses?: Record<string, string>;
  /** Soluções encontradas por etapa, mesmas chaves; ausente em resultados antigos */
  stage_solutions?: Record<string, number>;
  solver_time: string;
  log: string[];
  solution: {
    content: Content;
  };
  reports: {
    execution_time_results: Content;
    global_results: Content;
    professors_results: Content;
    distribution_results: Content;
  };
  /** Categorias deixadas fora dos objetivos; ausente em resultados antigos */
  excluded_categories?: string[];
};

export type SolveSubmitResponse = {
  job_id: string;
  status: string;
};

export type SolveJobStatus = 'PENDING' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'FAILED';

/** Estado de uma execução pausada */
export interface SolvePause {
  /** A pausa passou de 3 min e a execução devolveu a vaga do otimizador */
  slot_released: boolean;
  /** Continuar foi pedido e a execução espera uma vaga livre */
  waiting_slot: boolean;
  /** Segundos até a pausa encerrar a execução com a melhor solução, no momento da consulta */
  seconds_left: number;
}

/** Uma etapa lexicográfica, como a execução em andamento a reporta */
export interface SolveStageProgress {
  key: string;
  label: string;
  /**
   * Além de PENDING/RUNNING, todo status indica etapa encerrada: os outros
   * status do CP-SAT lançam erro antes de virar progresso.
   */
  status: 'PENDING' | 'RUNNING' | 'OPTIMAL' | 'FEASIBLE' | 'SKIPPED';
  /** Segundo da execução em que a etapa terminou (fim da faixa na barra); null até lá */
  ended_at: number | null;
  /** Soluções encontradas nesta etapa */
  solutions: number;
  /**
   * Melhor valor desta etapa; null até a primeira solução. O CP-SAT só expõe o
   * limite no callback de solução, então este campo e os três abaixo só mudam
   * quando surge uma solução melhor.
   */
  stage_value: number | null;
  /** Melhor limite provado; null até haver um */
  bound: number | null;
  /** Gap absoluto, nas unidades do objetivo */
  abs_gap: number | null;
  /** Gap relativo ao limite, em porcentagem */
  rel_gap: number | null;
}

/** Progresso de uma execução */
export interface SolveProgress {
  stage_index: number;
  stage_key: string;
  stage_label: string;
  /** Soluções da etapa atual; pular exige ao menos uma */
  solutions: number;
  /** Segundos desde o início, pelo relógio do servidor */
  elapsed: number;
  total_budget: number;
  stages: SolveStageProgress[];
}

export type SolveJobStatusResponse = {
  status: SolveJobStatus;
  /**
   * Presente quando COMPLETED; quando PAUSED, a melhor solução até agora com
   * status PAUSED, ou null se ainda não há solução
   */
  data?: SolverResponse | null;
  /** Presente quando FAILED; quando PAUSED, se o relatório da pausa falhou */
  error?: string | null;
  /** Núcleo de inviabilidade de uma execução que falhou, com destinos de salto */
  problems?: ApiProblem[] | null;
  /** Null enquanto o job espera na fila por uma vaga do otimizador */
  progress?: SolveProgress | null;
  /** Presente quando PAUSED */
  pause?: SolvePause;
};

/** Destino de um salto. `sheet` é o id da aba. */
export interface ApiTarget {
  sheet: 'professors' | 'disciplines' | 'classes' | 'preferences' | 'eligibility';
  line: number | null;
  column: number | null;
  row_key: string | null;
  col_key: string | null;
}

/** Um defeito na entrada ou em uma solução enviada */
export interface ApiProblem {
  code: string;
  problem: string;
  /** Null para um problema de uma solução pronta, que nenhuma edição isolada corrige */
  fix: string | null;
  message: string;
  targets: ApiTarget[];
}

export type RowPrimitiveValue = string | number | boolean | null;

/** A linha de uma solução na tabela de comparação global */
export type GlobalComparisonRecord = {
  "Solução": string;
  "Status": string;
  /** Por que uma solução FAILED falhou; null para uma avaliada */
  "Motivo": string | null;
  "Satisfação global (Obj 1)": number | null;
  "Equilíbrio da satisfação (Obj 2)": number | null;
  "Fragmentação global (Obj 3)": number | null;
  "Equilíbrio da fragmentação (Obj 4)": number | null;
};

export type ComparisonResponse = {
  status: string;
  log: string[];
  global_comparison: GlobalComparisonRecord[];
  professors_comparison: Record<string, RowPrimitiveValue>[];
  /** Categorias deixadas fora dos objetivos; ausente em resultados antigos */
  excluded_categories?: string[];
};

export interface EvaluationResponse {
  status: 'EVALUATED' | string;
  metrics: Content;
  log: string[];
  /** A atribuição avaliada; ausente em resultados antigos */
  solution?: {
    content: Content;
  };
  reports: {
    execution_time_results: Content;
    global_results: Content;
    professors_results: Content;
    distribution_results: Content;
  };
  /** Categorias deixadas fora dos objetivos; ausente em resultados antigos */
  excluded_categories?: string[];
}

export interface PydanticValidationError {
  loc?: (string | number)[];
  msg: string;
  type: string;
}

export interface CustomDataValidationErrorDetail {
  message: string;
  errors: ApiProblem[];
}

/**
 * Todo formato de `detail` do FastAPI: a string genérica, uma falha de domínio
 * com problemas, ou a lista do Pydantic para uma requisição malformada
 */
export type FastApiErrorDetail =
  | string
  | CustomDataValidationErrorDetail
  | PydanticValidationError[];

export interface FastApiErrorResponse {
  detail: FastApiErrorDetail;
}
