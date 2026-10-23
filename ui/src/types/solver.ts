export type Content = string | Record<string, unknown>[];

export type SolverResponse = {
  status: string;
  /**
   * CP-SAT status per lexicographic objective, keyed "1".."4". `status` is derived from
   * these: OPTIMAL only when every stage proved optimality.
   */
  objective_statuses?: Record<string, string>;
  /**
   * Solutions each objective visited, keyed the same way. Absent from a result
   * stored before the API sent them.
   */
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
  /** The categories the run left out of the objectives. Absent from a result stored before the API sent them. */
  excluded_categories?: string[];
};

export type SolveSubmitResponse = {
  job_id: string;
  status: string;
};

export type SolveJobStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

/** One lexicographic objective, as the running solver reports it */
export interface SolveStageProgress {
  key: string;
  label: string;
  /**
   * Anything but PENDING/RUNNING means the objective is done with: the other
   * CP-SAT statuses raise rather than reaching a progress record.
   */
  status: 'PENDING' | 'RUNNING' | 'OPTIMAL' | 'FEASIBLE' | 'SKIPPED';
  /**
   * Seconds into the run at which this objective ended, null while it has not.
   * Where its band ends on the bar; set once and never revised.
   */
  ended_at: number | null;
  /** Solutions this objective has found */
  solutions: number;
  /**
   * The best value this objective has reached. Null until it finds a solution.
   *
   * CP-SAT exposes a bound only from inside a solution callback, so this and
   * the three below stand still between two improved solutions.
   */
  stage_value: number | null;
  /** The best bound proved for it, null until one is */
  bound: number | null;
  /** Distance between the two, in the objective's own units */
  abs_gap: number | null;
  /** That distance as a share of the bound, in percent */
  rel_gap: number | null;
}

/** Where a running solve has got to. Null until the first objective starts. */
export interface SolveProgress {
  stage_index: number;
  stage_key: string;
  stage_label: string;
  /** Solutions found in the current objective. Skip needs at least one. */
  solutions: number;
  /** Seconds since the solve started, on the server's clock */
  elapsed: number;
  total_budget: number;
  stages: SolveStageProgress[];
}

export type SolveJobStatusResponse = {
  status: SolveJobStatus;
  /** Set once the job is COMPLETED */
  data?: SolverResponse | null;
  /** Set once the job has FAILED */
  error?: string | null;
  /** The infeasibility core names professors, so a failed solve carries jump targets too. */
  problems?: ApiProblem[] | null;
  /** Null while the job is queued: a slot has to come free before a stage can start. */
  progress?: SolveProgress | null;
};

/** A place to jump to. `sheet` is the id of the tab that holds it. */
export interface ApiTarget {
  sheet: 'professors' | 'disciplines' | 'classes' | 'preferences' | 'eligibility';
  line: number | null;
  column: number | null;
  row_key: string | null;
  col_key: string | null;
}

/** One thing wrong with the input or with an uploaded solution */
export interface ApiProblem {
  code: string;
  problem: string;
  /** Null for a finding about a finished solution, where no single edit would fix it */
  fix: string | null;
  message: string;
  targets: ApiTarget[];
}

export type RowPrimitiveValue = string | number | boolean | null;

/** One solution's line in the global comparison table */
export type GlobalComparisonRecord = {
  "Solução": string;
  "Status": string;
  /** Why a FAILED solution failed, in pt-BR. Null for an evaluated one. */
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
  /** The categories the run left out of the objectives. Absent from a result stored before the API sent them. */
  excluded_categories?: string[];
};

export interface EvaluationResponse {
  status: 'EVALUATED' | string;
  metrics: Content;
  log: string[];
  reports: {
    execution_time_results: Content;
    global_results: Content;
    professors_results: Content;
    distribution_results: Content;
  };
  /** The categories the run left out of the objectives. Absent from a result stored before the API sent them. */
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
 * Every shape FastAPI puts in `detail`: the catch-all string, a domain failure with its
 * problems, or Pydantic's list for a malformed request
 */
export type FastApiErrorDetail =
  | string
  | CustomDataValidationErrorDetail
  | PydanticValidationError[];

export interface FastApiErrorResponse {
  detail: FastApiErrorDetail;
}
