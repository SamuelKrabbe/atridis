export type Content = string | Record<string, unknown>[];

export type SolverResponse = {
  status: string;
  solver_time: string;
  log: string[];
  solution: {
    content: Content;
  };
  reports: {
    global_results: Content;
    professors_results: Content;
    distribution_results: Content;
  };
};


export interface EvaluationResponse {
  status: 'EVALUATED' | string;
  metrics: Content;
  log: string[];
  reports: {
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
