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
