"""Scoring of external solutions on the objectives the solver optimizes."""
import time
from typing import Any

import pandas as pd
from ortools.sat.python.cp_model import FEASIBLE, OPTIMAL, CpSolverStatus

from src.data import Data
from src.model.checker import SolutionChecker, parse_solution_row
from src.model.model import TCCModel
from src.model.reporter import SolutionReporter
from src.utils.exceptions import DataValidationError, ModelInfeasibleError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem


class SolutionEvaluator:
    """Scores a solution produced elsewhere on the four solver objectives.

    Typically the coordination's own spreadsheet. CP-SAT chooses nothing here:
    every x_cp is fixed to the given assignment, so the numbers are directly
    comparable with a generated solution.
    """

    # The comparison tables put one column per solution and the charts one bar
    # per solution inside each bin; past four, neither is readable
    MAX_COMPARED_SOLUTIONS: int = 4

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self.data: Data = data
        self.logger: ExecutionLogger = logger
        self.final_status: str = "Not evaluated yet"
        self.last_eval_model: TCCModel | None = None

    def evaluate_solution(self, solution: pd.DataFrame) -> dict[str, Any]:
        """Checks the solution against R1-R10, fixes every x_cp, then solves.

        Solving a fully fixed model is just constraint propagation, so the
        objective values come from the same expressions the solver optimizes
        rather than a parallel computation that could drift from the model.

        Args:
            solution: The assignment to score, one class per row.

        Returns:
            The metrics of the fixed-variable solve, shaped like the ones a
            real solve reports.

        Raises:
            ModelInfeasibleError: The solution breaks a hard rule, or the fixed
                assignment leaves the model without a solution.
            DataValidationError: A row names something the instance does not
                define, or no professor takes part in the objectives.
        """
        start_time = time.perf_counter()
        self.logger.header("Evaluating External Solution")

        eval_model = TCCModel(self.data, self.logger)
        eval_model.build()

        violations: list[Problem] = SolutionChecker(self.data).check(solution)
        if violations:
            raise ModelInfeasibleError(
                f"External solution violates {len(violations)} hard constraint(s).",
                problems=violations,
            )

        active_assignments: set[tuple[int, int]] = set()
        for idx, row in solution.iterrows():
            try:
                class_id, prof_id = parse_solution_row(self.data, row)
                active_assignments.add((class_id, prof_id))
            except (KeyError, ValueError, IndexError) as e:
                raise DataValidationError([Problem(
                    code=Code.A1,
                    problem=f"Row {idx} of the solution holds a reference that does not "
                            f"resolve ({e}).",
                )])

        for (class_id, prof_id), var in eval_model.x_cp.items():
            if (class_id, prof_id) in active_assignments:
                eval_model.model.add(var == 1)
            else:
                eval_model.model.add(var == 0)

        self.logger.log("Propagating constraints and calculating objective values...")
        status: CpSolverStatus = eval_model.solver.solve(eval_model.model)
        self.final_status = eval_model.solver.status_name(status)

        if status not in (OPTIMAL, FEASIBLE):
            msg = (
                f"Evaluation failed with status: {self.final_status}. "
                "Solution violates constraints."
            )
            self.logger.log(msg, level="ERROR")
            raise ModelInfeasibleError(msg)

        eval_model.solved_successfully = True
        solver = eval_model.solver

        obj1_val: float = (
            sum(solver.value(eval_model.W_p[p]) for p in eval_model.valid_profs) / eval_model.SCALE
        )
        obj2_val: float = solver.value(eval_model.W_min) / eval_model.SCALE
        obj3_val: int = sum(solver.value(eval_model.N_p[p]) for p in eval_model.frag_profs)
        obj4_val: int = solver.value(eval_model.N_max)

        metrics: dict[str, Any] = {
            "solver_max_time": 0.0, "loosen_obj1": 0.0, "loosen_obj2": 0.0, "loosen_obj3": 0,
            "result_obj_1": round(obj1_val, 2), "result_obj_2": round(obj2_val, 2),
            "result_obj_3": obj3_val, "result_obj_4": obj4_val,
            "final_status": self.final_status,
            "total_execution_time": round(time.perf_counter() - start_time, 2),
            "solver_total_time": round(solver.wall_time, 2)
        }

        # No lexicographic stages: one fixed-variable solve yields all four
        # values, so every objective shares its status and its stage value is
        # the final one
        for i in range(1, 5):
            metrics[f"max_time_obj_{i}"] = 0.0
            metrics[f"time_obj_{i}"] = 0.0
            metrics[f"status_obj_{i}"] = self.final_status
            metrics[f"stage_result_obj_{i}"] = metrics[f"result_obj_{i}"]
            eval_model.stage_statuses[str(i)] = self.final_status

        eval_model.final_status = self.final_status

        self.logger.header("Evaluation Complete")
        self.logger.log(f"Global Satisfaction (Obj 1)   : {metrics['result_obj_1']}")
        self.logger.log(f"Satisfaction Balance (Obj 2)  : {metrics['result_obj_2']}")
        self.logger.log(f"Global Fragmentation (Obj 3)  : {metrics['result_obj_3']}")
        self.logger.log(f"Fragmentation Balance (Obj 4) : {metrics['result_obj_4']}")

        eval_model.metrics = metrics
        self.last_eval_model = eval_model
        return metrics

    def compare_solutions(self, solutions: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
        """Evaluates each named solution and assembles the comparison tables.

        Args:
            solutions: Solution name -> assignment. Between two and
                MAX_COMPARED_SOLUTIONS of them.

        Returns:
            "global_comparison", one row per solution, and
            "professors_comparison", one row per professor. A solution that
            fails a hard rule is marked FAILED and left out of the
            per-professor table, so one bad file does not sink the benchmark.

        Raises:
            DataValidationError: Fewer than two solutions, or more than
                MAX_COMPARED_SOLUTIONS, were given.
        """
        if len(solutions) < 2:
            raise DataValidationError([Problem(
                code=Code.A3,
                problem=f"Only {len(solutions)} solution file(s) were uploaded.",
                fix="Upload at least two solutions to compare.",
            )])

        if len(solutions) > self.MAX_COMPARED_SOLUTIONS:
            raise DataValidationError([Problem(
                code=Code.A3,
                problem=f"{len(solutions)} solution files were uploaded.",
                fix=f"Compare at most {self.MAX_COMPARED_SOLUTIONS} solutions at a time.",
            )])

        self.logger.header(f"Benchmarking {len(solutions)} Solutions")
        global_records: list[dict[str, Any]] = []
        
        prof_dfs: list[pd.DataFrame | pd.Series] = []

        for name, df_sol in solutions.items():
            self.logger.log(f"Running evaluation pipeline for solution: '{name}'...")
            try:
                metrics: dict[str, Any] = self.evaluate_solution(df_sol)
                eval_model = self.last_eval_model
                assert eval_model is not None
                solver = eval_model.solver

                # W_min/N_max are absent with no valid professors; the
                # objective values are still reported
                try:
                    W_min: float | None = round(
                        solver.value(eval_model.W_min) / eval_model.SCALE, 2
                    )
                    N_max: int | None = solver.value(eval_model.N_max)
                except Exception:
                    W_min = N_max = None

                global_records.append({
                    "Solution Name": name, "Status": "EVALUATED",
                    "Global Satisfaction (Obj 1)": metrics.get("result_obj_1"),
                    "Satisfaction Balance (Obj 2)": metrics.get("result_obj_2"),
                    "Global Fragmentation (Obj 3)": metrics.get("result_obj_3"),
                    "Fragmentation Balance (Obj 4)": metrics.get("result_obj_4"),
                    "Min Weight (W_min)": W_min, "Max Disciplines (N_max)": N_max,
                    "Evaluation Time [s]": metrics.get("total_execution_time")
                })

                reporter = SolutionReporter(eval_model)
                df_profs: pd.DataFrame = reporter.get_profs_results_df()
                
                # Weight, disciplines, load and overload are also what the
                # distribution charts bin, so they have to survive the subset
                df_profs_subset: pd.DataFrame | pd.Series = df_profs[[
                    "Professor", "Weight (W_p)", "Imbalance (∆_p)",
                    "Different disciplines (N_p)", "Assigned Average Teaching Load",
                    "Teaching Overload (TO_p)"
                ]].copy()

                df_profs_subset.columns = [
                    "Professor", f"Weight [{name}]", f"Imbalance [{name}]",
                    f"Disciplines [{name}]", f"Avg Load [{name}]",
                    f"Overload [{name}]"
                ]
                prof_dfs.append(df_profs_subset)

            except Exception as e:
                self.logger.log(f"Failed to evaluate solution '{name}': {str(e)}", level="ERROR")
                global_records.append({
                    "Solution Name": name, "Status": "FAILED",
                    "Global Satisfaction (Obj 1)": None, "Satisfaction Balance (Obj 2)": None,
                    "Global Fragmentation (Obj 3)": None, "Fragmentation Balance (Obj 4)": None,
                    "Min Weight (W_min)": None, "Max Disciplines (N_max)": None,
                    "Evaluation Time [s]": None
                })

        df_global_comp = pd.DataFrame(global_records)
        df_profs_comp = pd.DataFrame()

        if prof_dfs:
            indexed_dfs: list[pd.DataFrame] = [
                (df.to_frame() if isinstance(df, pd.Series) else df).set_index("Professor")
                for df in prof_dfs
            ]
            df_profs_comp = pd.concat(indexed_dfs, axis=1, join="outer").reset_index()

        self.logger.header("Comparison Complete")
        self.logger.log(f"Successfully benchmarked {len(solutions)} solutions.")

        return {"global_comparison": df_global_comp, "professors_comparison": df_profs_comp}
