export type Content = string | Record<string, unknown>[];

export type SolverResponse = {
  status: string;
  // CP-SAT status per lexicographic objective, keyed "1".."4". `status` is derived from
  // these: OPTIMAL only when every stage proved optimality
  objective_statuses?: Record<string, string>;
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
};

export type SolveSubmitResponse = {
  job_id: string;
  status: string;
};

export type SolveJobStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export type SolveJobStatusResponse = {
  status: SolveJobStatus;
  data?: SolverResponse | null;
  error?: string | null;
  // The infeasibility core names professors, so a failed solve carries jump targets too
  problems?: ApiProblem[] | null;
};

/** A place to jump to. `sheet` is the id of the tab that holds it. */
export interface ApiTarget {
  sheet: 'professors' | 'disciplines' | 'classes' | 'preferences' | 'eligibility';
  line: number | null;
  column: number | null;
  row_key: string | null;
  col_key: string | null;
}

/** One thing wrong with the input or with an uploaded solution. */
export interface ApiProblem {
  code: string;
  problem: string;
  // Null for a finding about a finished solution, where no single edit would fix it
  fix: string | null;
  message: string;
  targets: ApiTarget[];
}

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
}

export interface PydanticValidationError {
  loc: (string | number)[];
  msg: string;
  type: string;
}

export interface CustomDataValidationErrorDetail {
  message: string;
  // Plain strings come from an older API build, which sent no targets
  errors: (ApiProblem | string)[];
}

// The 'detail' field can take 3 distinct shapes
export type FastApiErrorDetail =
  | string
  | CustomDataValidationErrorDetail
  | PydanticValidationError[];

export interface FastApiErrorResponse {
  detail: FastApiErrorDetail;
}
