"""Scoring of external solutions on the objectives the solver optimizes"""
import time
from typing import Any

import pandas as pd
from ortools.sat.python.cp_model import FEASIBLE, OPTIMAL, CpSolverStatus

from src.data import Data
from src.model.checker import SolutionChecker, parse_solution_row, unresolved_row_problem
from src.model.model import PDTFModel, format_objective
from src.model.reporter import PDS_COLUMN, PREASSIGNED_DISCS_COLUMN, SolutionReporter
from src.utils.exceptions import DataValidationError, ModelInfeasibleError, PDTFModelError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem


def failure_reason(exc: PDTFModelError) -> str:
    """The one line of a comparison row that says why a solution failed.

    The response carries no problem list per solution, so the first problem
    is quoted and the rest are counted.
    """
    if not exc.problems:
        return exc.user_message
    problem: Problem = exc.problems[0]
    first: str = " ".join(part for part in (problem.problem, problem.where, problem.fix) if part)
    rest: int = len(exc.problems) - 1
    if rest == 0:
        return f"{exc.user_message} {first}"
    return f"{exc.user_message} {first} E mais {rest} problema(s)."


class SolutionEvaluator:
    """Scores a solution produced elsewhere on the four solver objectives.

    Typically the coordination's own spreadsheet. CP-SAT chooses nothing here:
    every x_cp is fixed to the given assignment, so the numbers are directly
    comparable with a generated solution.
    """

    # One table column and one bar per solution; past four, neither is readable.
    MAX_COMPARED_SOLUTIONS: int = 4

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self.data: Data = data
        self.logger: ExecutionLogger = logger
        self.final_status: str = "Ainda não avaliada"
        self.last_eval_model: PDTFModel | None = None

    def evaluate_solution(self, solution: pd.DataFrame) -> dict[str, Any]:
        """Checks the solution against R1-R7, fixes every x_cp, then solves.

        Solving a fully fixed model is just constraint propagation, so the
        objective values come from the same expressions the solver optimizes
        rather than a parallel computation that could drift from the model.

        Args:
            solution: The assignment to score, one class per row

        Returns:
            The metrics of the fixed-variable solve, shaped like the ones a
            real solve reports

        Raises:
            ModelInfeasibleError: The solution breaks a hard rule, or the fixed
                assignment leaves the model without a solution.
            DataValidationError: A row names something the instance does not
                define, or no professor takes part in the objectives.
        """
        start_time = time.perf_counter()
        self.logger.header("Evaluating External Solution")

        eval_model = PDTFModel(self.data, self.logger)
        eval_model.build()

        violations: list[Problem] = SolutionChecker(self.data).check(solution)
        if violations:
            raise ModelInfeasibleError(
                f"The submitted solution violates {len(violations)} hard constraint(s).",
                problems=violations,
                user_message=(
                    f"A solução enviada viola {len(violations)} restrição(ões) rígida(s)."
                ),
            )

        # The checker has rejected every row that does not resolve (A1), so a
        # failure here is a checker gap. It is still reported as the file's
        # problem: the user can fix the file, not the checker.
        active_assignments: set[tuple[int, int]] = set()
        for idx, row in solution.iterrows():
            try:
                class_id, prof_id = parse_solution_row(self.data, row)
                active_assignments.add((class_id, prof_id))
            except (KeyError, ValueError, IndexError) as exc:
                raise DataValidationError([unresolved_row_problem(idx, exc)]) from exc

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
                f"Evaluation failed with status {self.final_status}: the solution "
                "violates constraints."
            )
            self.logger.log(msg, level="ERROR")
            # The checker found nothing, so a rule it does not recompute is
            # what failed; naming no rule beats blaming the wrong one.
            raise ModelInfeasibleError(msg, user_message=(
                f"A solução passou na verificação regra a regra (R1–R7 e pré-atribuições), "
                f"mas o modelo não a aceitou (status {self.final_status}). Isso indica uma "
                "divergência entre o verificador e o modelo, não um erro no arquivo: "
                "guarde a solução e os dados de entrada e informe o problema."
            ))

        eval_model.solved_successfully = True
        solver = eval_model.solver

        professor_count: int = len(eval_model.P_otm)
        obj1_val: float = sum(
            solver.value(eval_model.W_p[p]) for p in eval_model.P_otm
        ) / (eval_model.SCALE * professor_count)
        obj2_val: float = solver.value(eval_model.W_min) / eval_model.SCALE
        obj3_val: float = sum(
            solver.value(eval_model.N_p[p]) for p in eval_model.P_otm
        ) / professor_count
        obj4_val: int = solver.value(eval_model.N_max)

        metrics: dict[str, Any] = {
            "relax_obj1": 0.0, "relax_obj2": 0.0, "relax_obj3": 0,
            "result_obj_1": format_objective("1", obj1_val),
            "result_obj_2": format_objective("2", obj2_val),
            "result_obj_3": format_objective("3", obj3_val),
            "result_obj_4": format_objective("4", obj4_val),
            "final_status": self.final_status,
            "total_execution_time": round(time.perf_counter() - start_time, 2),
            "solver_total_time": round(solver.wall_time, 2)
        }

        # No lexicographic stages: one fixed-variable solve yields all four
        # values, so every objective shares its status and its stage value is
        # the final one.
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
            fails a hard rule is marked FAILED, with the reason under "Motivo",
            and left out of the per-professor table, so one bad file does not
            sink the benchmark.

        Raises:
            DataValidationError: Fewer than two solutions, or more than
                MAX_COMPARED_SOLUTIONS, were given.
        """
        if len(solutions) < 2:
            raise DataValidationError([Problem(
                code=Code.A3,
                problem=f"Apenas {len(solutions)} arquivo(s) de solução foram enviados.",
                fix="Envie ao menos duas soluções para comparar.",
            )])

        if len(solutions) > self.MAX_COMPARED_SOLUTIONS:
            raise DataValidationError([Problem(
                code=Code.A3,
                problem=f"{len(solutions)} arquivos de solução foram enviados.",
                fix=f"Compare no máximo {self.MAX_COMPARED_SOLUTIONS} soluções por vez.",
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

                global_records.append({
                    "Solução": name, "Status": "EVALUATED", "Motivo": None,
                    "Satisfação global (Obj 1)": metrics.get("result_obj_1"),
                    "Equilíbrio da satisfação (Obj 2)": metrics.get("result_obj_2"),
                    "Fragmentação global (Obj 3)": metrics.get("result_obj_3"),
                    "Equilíbrio da fragmentação (Obj 4)": metrics.get("result_obj_4"),
                })

                reporter = SolutionReporter(eval_model, staged=False)
                df_profs: pd.DataFrame = reporter.get_profs_results_df()
                
                # Also what the distribution charts bin and filter by, so they
                # must survive.
                df_profs_subset: pd.DataFrame | pd.Series = df_profs[[
                    "Professor", "Categoria", "Carga horária atribuída — média",
                    "Peso anual médio (W_p)", "Disciplinas diferentes (N_p)",
                    PREASSIGNED_DISCS_COLUMN, PDS_COLUMN,
                    "Carga horária excedente (TO_p)", "Desbalanceamento (Δ_p)"
                ]].copy()

                df_profs_subset.columns = [
                    "Professor", "Categoria", f"Carga média [{name}]", f"Peso [{name}]",
                    f"Disciplinas [{name}]", f"Pré-atribuídas [{name}]", f"PDS [{name}]",
                    f"Excedente [{name}]",
                    f"Desbalanceamento [{name}]"
                ]
                prof_dfs.append(df_profs_subset)

            # Only a domain failure is the file's fault; anything else is a
            # bug and must surface as one.
            except PDTFModelError as exc:
                self.logger.log(
                    f"Failed to evaluate solution '{name}': {exc}"
                    + "".join(
                        f"\n  - [{problem.code.value}] "
                        + ", ".join(
                            f"{target.sheet.value}:{target.line}" for target in problem.targets
                        )
                        for problem in exc.problems
                    ),
                    level="ERROR",
                )
                global_records.append({
                    "Solução": name, "Status": "FAILED", "Motivo": failure_reason(exc),
                    "Satisfação global (Obj 1)": None, "Equilíbrio da satisfação (Obj 2)": None,
                    "Fragmentação global (Obj 3)": None, "Equilíbrio da fragmentação (Obj 4)": None,
                })

        df_global_comp = pd.DataFrame(global_records)
        df_profs_comp = pd.DataFrame()

        if prof_dfs:
            indexed_dfs: list[pd.DataFrame] = [
                (df.to_frame() if isinstance(df, pd.Series) else df)
                .set_index(["Professor", "Categoria"])
                for df in prof_dfs
            ]
            df_profs_comp = pd.concat(indexed_dfs, axis=1, join="outer").reset_index()

        self.logger.header("Comparison Complete")
        self.logger.log(f"Successfully benchmarked {len(solutions)} solutions.")

        return {"global_comparison": df_global_comp, "professors_comparison": df_profs_comp}
