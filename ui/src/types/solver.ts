export type Content = string | Record<string, unknown>[];

export type SolverResponse = {
  status: string;
  // CP-SAT status per lexicographic objective, keyed "1".."4". `status` is derived from
  // these: OPTIMAL only when every stage proved optimality.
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
}

export interface PydanticValidationError {
  loc: (string | number)[];
  msg: string;
  type: string;
}

export interface CustomDataValidationErrorDetail {
  message: string;
  errors: string[];
}

// The 'detail' field can take 3 distinct shapes
export type FastApiErrorDetail =
  | string
  | CustomDataValidationErrorDetail
  | PydanticValidationError[];

export interface FastApiErrorResponse {
  detail: FastApiErrorDetail;
}
