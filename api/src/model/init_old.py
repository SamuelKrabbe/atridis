from ortools.sat.python.cp_model import (
    CpModel, 
    CpSolver, 
    CpSolverStatus, 
    IntVar, 
    LinearExpr, 
    OPTIMAL, 
    FEASIBLE,
    INFEASIBLE,
    UNKNOWN
)
from collections import defaultdict
from pathlib import Path
from typing import Any, Literal
import pandas as pd
import time

from src.model.checker import SolutionChecker
from src.utils.exceptions import (
    ModelStateError, 
    DataValidationError,
    ModelInfeasibleError,
    SolverTimeLimitError
)
from src.utils.logger import ExecutionLogger
from src.data.constants import Constants
from src.data import Data

class TCCModel:
    """
    CP-SAT model that assigns classes to professors via lexicographic multi-objective optimization.
    """

    EXCLUDED_PROF_TYPES: list[str] = ["SUBST", "VOLUNT", "EXTERNO"]
    SCALE: int = 100

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self._data: Data = data
        self._logger: ExecutionLogger = logger
        self._model: CpModel = CpModel()
        self._solver: CpSolver = CpSolver()

        self._start_time: float = 0.0
        self.solver_total_time: float = 0.0
        self._execution_log: list[str] = []
        self._solved_successfully: bool = False
        self.final_status: str = "Model has not been solved yet."
        self.metrics: dict[str, Any] = {}

    # === CORE PUBLIC PIPELINE ===

    def build(self) -> None:
        """
        Builds all model variables and constraints.
        """

        self._build_variables()
        self._build_constraints()

    def solve(
            self, 
            solver_max_time: float, 
            solver_debug_mode: bool,
            loosen_obj1: float,
            loosen_obj2: float,
            loosen_obj3: int
            ) -> None:
        """
        Solves the model in 4 sequential stages (one per objective), 
        locking in each result before loosening it and moving to the next.
        """

        model: CpModel = self._model
        solver: CpSolver = self._solver

        self._start_time = time.perf_counter()
        self.solver_total_time = 0.0
        self._execution_log = []
        self._solved_successfully = False
        self.final_status = "Model has not been solved yet."
        self.metrics = {"solver_max_time": round(solver_max_time, 2)}
        self.metrics["loosen_obj1"] = round((1 - loosen_obj1) * 100, 2)
        self.metrics["loosen_obj2"] = round((loosen_obj2 - 1) * 100, 2)
        self.metrics["loosen_obj3"] = loosen_obj3

        self._logger.header("Initializing Optimization Solver")

        if solver_max_time < 70.0:
            self._logger.log(
                    "For best results, the max solver time should be at least 70s.", 
                    level="WARN"
                    )
        
        self._logger.log(f"Solver max time set to: {solver_max_time:.2f}s")
        self._logger.log(f"Loosen factor for objective 1 set to: {loosen_obj1:.2f}")
        self._logger.log(f"Loosen factor for objective 2 set to: {loosen_obj2:.2f}")
        self._logger.log(f"Loosen factor for objective 3 set to: {loosen_obj3}")

        solver.parameters.log_search_progress = solver_debug_mode

        objectives: list[dict[str, Any]] = [
            {
                "key": "1", "label": "Global satisfaction", "fraction": 0.4, "scale": self.SCALE,
                "expr": lambda: sum(self.W_p[prof_id] for prof_id in self.valid_profs), 
                "sense": "max",
                "loosen": lambda expression, value: model.add(expression >= int(value * loosen_obj1))
            },
            {
                "key": "2", "label": "Satisfaction balance", "fraction": 0.1, "scale": self.SCALE,
                "expr": lambda: self.W_max - self.W_min, 
                "sense": "min",
                "loosen": lambda expression, value: model.add(expression <= int(value * loosen_obj2))
            },
            {
                "key": "3", "label": "Global fragmentation", "fraction": 0.4, "scale": 1,
                "expr": lambda: sum(self.N_p[prof_id] for prof_id in self.valid_profs), 
                "sense": "min",
                "loosen": lambda expression, value: model.add(expression <= value + loosen_obj3)
            },
            {
                "key": "4", "label": "Fragmentation balance", "fraction": 0.1, "scale": 1,
                "expr": lambda: self.N_max - self.N_min, 
                "sense": "min", 
                "loosen": None
            },
        ]

        total_objectives = len(objectives)

        for objective in objectives:
            expression: LinearExpr = objective["expr"]()
            if objective["sense"] == "max":
                model.maximize(expression)
            else:
                model.minimize(expression)

            elapsed_time: float = time.perf_counter() - self._start_time
            stage_time: float = max(1.0, min(
                solver_max_time * objective["fraction"], 
                solver_max_time - elapsed_time
                ))
            solver.parameters.max_time_in_seconds = stage_time

            self.metrics[f"max_time_obj_{objective['key']}"] = round(stage_time, 2)
            
            self._logger.log(
                    f"Solving stage {objective['key']}/{total_objectives}: "
                    f"{objective['label']} (Allocated time: {stage_time:.2f}s)"
                    )

            stage_start_time: float = time.perf_counter()
            status: CpSolverStatus = solver.solve(model)

            self.metrics[f"time_obj_{objective['key']}"] = round(time.perf_counter() - stage_start_time, 2)
            self.solver_total_time += solver.wall_time
            self.final_status = solver.status_name(status)

            if status not in (OPTIMAL, FEASIBLE):
                if status == INFEASIBLE:
                    msg = (
                        f"Stage {objective['key']} ({objective['label']}) failed: "
                        "The model is mathematically INFEASIBLE. Check your constraints "
                        "(e.g. teaching loads, PDS limits, etc)."
                    )
                    self._logger.log(msg, level="ERROR")
                    raise ModelInfeasibleError(msg)
                
                elif status == UNKNOWN:
                    msg = (
                        f"Stage {objective['key']} ({objective['label']}) failed: "
                        f"Solver timed out after {stage_time:.2f}s without finding a solution. "
                        "Try increasing the 'solver_max_time' parameter."
                    )
                    self._logger.log(msg, level="ERROR")
                    raise SolverTimeLimitError(msg)
                
                else:
                    msg = f"Stage {objective['key']} ({objective['label']}) " \
                            f"terminated with unexpected status: {self.final_status}."
                    self._logger.log(msg, level="ERROR")
                    raise ModelStateError(msg)

            best_value: float = solver.value(expression)
            result: float = best_value / objective["scale"]
            self.metrics[f"result_obj_{objective['key']}"] = round(result, 2)
            self._logger.log(
                    f"Stage {objective['key']} optimized successfully. Value recorded: {result:.2f}"
                    )

            if objective["loosen"]:
                objective["loosen"](expression, best_value)
            
            self._add_current_solution_as_hint()

        self._solved_successfully = True

        total_duration: float = time.perf_counter() - self._start_time
        self.metrics["total_execution_time"] = round(total_duration, 2)
        self.metrics["solver_total_time"] = round(self.solver_total_time, 2)

        self._logger.header("Final Statistics")
        self._logger.log(f"Status               : {self.final_status}")
        self._logger.log(f"Solver total time    : {self.solver_total_time:.2f}s")
        self._logger.log(f"Total execution time : {total_duration:.2f}s")

    def evaluate_solution(self, solution: pd.DataFrame) -> dict[str, Any]:
        """
        Takes an existing assignment solution (pd.DataFrame), pushes it through the CP-SAT
        pipeline by fixing decision variables, validates constraint feasibility, and computes
        all objective metrics and auxiliary variable values.
        """

        self._start_time = time.perf_counter()
        self._execution_log = []
        self._solved_successfully = False
        self.final_status = "Evaluating external solution..."
        self.metrics = {"solver_max_time": 0.0, "loosen_obj1": 0.0, "loosen_obj2": 0.0, "loosen_obj3": 0}

        self._logger.header("Evaluating External Solution")

        self._model = CpModel()
        self._solver = CpSolver()
        self.build()

        data: Data = self._data
        model: CpModel = self._model
        solver: CpSolver = self._solver

        violations = SolutionChecker(data).check(solution)
        if violations:
            msg = f"External solution violates {len(violations)} hard constraint(s)."
            raise ModelInfeasibleError(msg + "\n  - " + "\n  - ".join(violations))

        active_assignments: set[tuple[int, int]] = set()
        for idx, row in solution.iterrows():
            try:
                prof_id: int = data.prof_to_id[str(row[Constants.SOLUTION_PROF_ASSIGNED]).strip()]
                disc_id: int = data.disc_to_id[str(row[Constants.SOLUTION_DISC]).strip()]
                class_num: int = int(str(row[Constants.SOLUTION_CLASS_NUM]).strip())
                semester: int = int(str(row[Constants.SOLUTION_SEM]).strip())
                
                class_id: int = data.class_to_id[(class_num, disc_id, semester)]
                active_assignments.add((class_id, prof_id))
            except KeyError as e:
                raise DataValidationError([
                    f"Row {idx} contains unrecognized Professor, "
                    f"Discipline, or Class mapping: {e}"
                    ])

        # Fix decision variables x_cp to 1 if in the solution, 0 otherwise
        for (class_id, prof_id), var in self.x_cp.items():
            if (class_id, prof_id) in active_assignments:
                model.add(var == 1)
            else:
                model.add(var == 0)

        self._logger.log("Propagating constraints and calculating objective values...")
        status: CpSolverStatus = solver.solve(model)
        self.solver_total_time = solver.wall_time
        self.final_status = solver.status_name(status)

        if status not in (OPTIMAL, FEASIBLE):
            msg = (
                f"External solution evaluation failed with status: {self.final_status}. "
                "The provided Solution violates one or more hard model constraints (R1-R10)."
            )
            self._logger.log(msg, level="ERROR")
            raise ModelInfeasibleError(msg)

        self._solved_successfully = True

        obj1_val: float = sum(
                solver.value(self.W_p[prof_id]) 
                for prof_id in self.valid_profs
                ) / self.SCALE
        obj2_val: float = (solver.value(self.W_max) - solver.value(self.W_min)) / self.SCALE
        obj3_val: int = sum(
                solver.value(self.N_p[prof_id]) 
                for prof_id in self.valid_profs
                )
        obj4_val: int = solver.value(self.N_max) - solver.value(self.N_min)

        self.metrics["result_obj_1"] = round(obj1_val, 2)
        self.metrics["result_obj_2"] = round(obj2_val, 2)
        self.metrics["result_obj_3"] = obj3_val
        self.metrics["result_obj_4"] = obj4_val
        
        # Zero out stage execution times for clean reporting
        for i in range(1, 5):
            self.metrics[f"max_time_obj_{i}"] = 0.0
            self.metrics[f"time_obj_{i}"] = 0.0

        total_duration = time.perf_counter() - self._start_time
        self.metrics["total_execution_time"] = round(total_duration, 2)
        self.metrics["solver_total_time"] = round(self.solver_total_time, 2)

        self._logger.header("Evaluation Complete")
        self._logger.log(f"Global Satisfaction (Obj 1)   : {self.metrics['result_obj_1']}")
        self._logger.log(f"Satisfaction Balance (Obj 2)  : {self.metrics['result_obj_2']}")
        self._logger.log(f"Global Fragmentation (Obj 3)  : {self.metrics['result_obj_3']}")
        self._logger.log(f"Fragmentation Balance (Obj 4) : {self.metrics['result_obj_4']}")

        return self.metrics

    def compare_solutions(
            self, 
            solutions: dict[str, pd.DataFrame]
            ) -> dict[str, pd.DataFrame]:
        """
        Evaluates and compares multiple class assignment solutions side-by-side.
        
        Parameters:
            solutions: A dictionary mapping solution names/labels to their respective 
                       assignment DataFrames (e.g., {"Baseline": df1, "Relaxed Obj1": df2}).
                       
        Returns:
            A dictionary containing two DataFrames:
            - 'global_comparison': Objective values and global metrics side-by-side.
            - 'professors_comparison': Per-professor load and balance metrics side-by-side.
        """

        if len(solutions) < 2:
            raise DataValidationError(["At least two solutions must be provided for comparison."])

        self._logger.header(f"Benchmarking {len(solutions)} Solutions")

        global_records: list[dict[str, Any]] = []
        prof_dfs: list[pd.DataFrame | pd.Series] = []

        for name, df_sol in solutions.items():
            self._logger.log(f"Running evaluation pipeline for solution: '{name}'...")
            
            try:
                metrics: dict[str, Any] = self.evaluate_solution(df_sol)
                solver: CpSolver = self._solver

                try:
                    W_max: float | None = round(solver.value(self.W_max) / self.SCALE, 2)
                    W_min: float | None = round(solver.value(self.W_min) / self.SCALE, 2)
                    N_max: int | None = solver.value(self.N_max)
                    N_min: int | None = solver.value(self.N_min)
                except Exception:
                    W_max, W_min, N_max, N_min = None, None, None, None

                global_records.append({
                    "Solution Name": name,
                    "Status": self.final_status,
                    "Global Satisfaction (Obj 1)": metrics.get("result_obj_1"),
                    "Satisfaction Balance (Obj 2)": metrics.get("result_obj_2"),
                    "Global Fragmentation (Obj 3)": metrics.get("result_obj_3"),
                    "Fragmentation Balance (Obj 4)": metrics.get("result_obj_4"),
                    "Max Weight (W_max)": W_max,
                    "Min Weight (W_min)": W_min,
                    "Max Disciplines (N_max)": N_max,
                    "Min Disciplines (N_min)": N_min,
                    "Evaluation Time [s]": metrics.get("total_execution_time")
                })

                df_profs: pd.DataFrame = self.get_profs_results_df()
                df_profs_subset: pd.DataFrame | pd.Series = df_profs[[
                    "Professor", 
                    "Weight (W_p)", 
                    "Imbalance (∆_p)", 
                    "Different disciplines (N_p)", 
                    "Assigned Total Annual Teaching Load (ATL_p)"
                ]].copy()

                df_profs_subset.columns = [
                    "Professor",
                    f"Weight [{name}]",
                    f"Imbalance [{name}]",
                    f"Disciplines [{name}]",
                    f"Total ATL [{name}]"
                ]
                prof_dfs.append(df_profs_subset)

            except Exception as e:
                self._logger.log(f"Failed to evaluate solution '{name}': {str(e)}", level="ERROR")
                global_records.append({
                    "Solution Name": name,
                    "Status": f"FAILED: {str(e)[:30]}...",
                    "Global Satisfaction (Obj 1)": None,
                    "Satisfaction Balance (Obj 2)": None,
                    "Global Fragmentation (Obj 3)": None,
                    "Fragmentation Balance (Obj 4)": None,
                    "Max Weight (W_max)": None,
                    "Min Weight (W_min)": None,
                    "Max Disciplines (N_max)": None,
                    "Min Disciplines (N_min)": None,
                    "Evaluation Time [s]": None
                })

        df_global_comp: pd.DataFrame = pd.DataFrame(global_records)
        df_profs_comp: pd.DataFrame = pd.DataFrame()

        if prof_dfs:
            indexed_dfs: list[pd.DataFrame] = [
                (df.to_frame() if isinstance(df, pd.Series) else df).set_index("Professor")
                for df in prof_dfs
            ]
            df_profs_comp = pd.concat(indexed_dfs, axis=1, join="outer").reset_index()

        self._logger.header("Comparison Complete")
        self._logger.log(f"Successfully benchmarked {len(solutions)} solutions.")

        return {
            "global_comparison": df_global_comp,
            "professors_comparison": df_profs_comp
        }

    # === PRIMARY PUBLIC OUTPUTS ===

    def solution(self) -> dict[str, Any]:
        """
        Returns the class-professor assignment solution as CSV content.
        """

        if not self._solved_successfully:
            raise ModelStateError("No valid solution available: solver did not complete successfully.")

        df: pd.DataFrame = self.get_assignments_df()

        return {
            "content": df.to_csv(index=False)
        }

    def reports(self) -> dict[str, Any]:
        """
        Returns global, per-professor, and distribution result reports as CSV content.
        """

        if not self._solved_successfully:
            raise ModelStateError("No valid solution available: solver did not complete successfully.")

        df_global: pd.DataFrame = self.get_global_results_df()
        df_profs: pd.DataFrame = self.get_profs_results_df()
        df_distribution: pd.DataFrame = self.get_distribution_results_df()

        return {
            "global_results": df_global.to_csv(index=False),
            "professors_results": df_profs.to_csv(index=False),
            "distribution_results": df_distribution.to_csv(index=False)
        }

    # === DATA ACCESSORS (DATAFRAMES) ===

    def get_assignments_df(self) -> pd.DataFrame:
        """
        Builds a table of the final class-to-professor assignments, 
        sorted by semester, discipline, and class number.
        """

        data: Data = self._data
        solver: CpSolver = self._solver
        results: list[dict[str, Any]] = []

        for class_id in data.classes.index:
            class_num, disc_id, semester = data.id_to_class[class_id]
            disc_alias: str = data.id_to_disc[disc_id]

            for prof_id in data.profs.index:
                if (class_id, prof_id) in self.x_cp \
                and solver.value(self.x_cp[class_id, prof_id]) == 1:
                    results.append({
                        Constants.SOLUTION_SEM: semester,
                        Constants.SOLUTION_DISC: disc_alias,
                        Constants.SOLUTION_CLASS_NUM: class_num,
                        Constants.SOLUTION_PROF_ASSIGNED: data.id_to_prof[prof_id]
                    })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=[
            Constants.SOLUTION_SEM, 
            Constants.SOLUTION_DISC, 
            Constants.SOLUTION_CLASS_NUM
            ])

    def get_global_results_df(self) -> pd.DataFrame:
        """
        Builds a summary table of solver timing, weight/discipline extremes, 
        loosening factors, and per-stage objective results.
        """
        
        solver: CpSolver = self._solver
        
        try:
            max_weight: float | None = solver.value(self.W_max) / self.SCALE
            min_weight: float | None = solver.value(self.W_min) / self.SCALE
            max_discs: int | None = solver.value(self.N_max)
            min_discs: int | None = solver.value(self.N_min)
        except Exception:
            max_weight = None
            min_weight = None
            max_discs = None
            min_discs = None

        report_data: dict[str, list[Any]] = {
            "Metric": [
                "Solver max time (global) [s]",
                "Max time obj 1 [s]",
                "Max time obj 2 [s]",
                "Max time obj 3 [s]",
                "Max time obj 4 [s]",
                "Solver total time (internal) [s]",
                "Total execution time [s]",
                "Execution time obj 1 [s]",
                "Execution time obj 2 [s]",
                "Execution time obj 3 [s]",
                "Execution time obj 4 [s]",
                "Max weight (W_max)",
                "Min weight (W_min)",
                "Max disciplines (N_max)",
                "Min disciplines (N_min)",
                "Loosen Factor obj 1 [%]",
                "Loosen Factor obj 2 [%]",
                "Loosen Factor obj 3",
                "Result obj 1 (Global satisfaction)",
                "Result obj 2 (Satisfaction balance)",
                "Result obj 3 (Global fragmentation)",
                "Result obj 4 (Fragmentation balance)"
            ],
            "Value": [
                self.metrics.get("solver_max_time"),
                self.metrics.get("max_time_obj_1"),
                self.metrics.get("max_time_obj_2"),
                self.metrics.get("max_time_obj_3"),
                self.metrics.get("max_time_obj_4"),
                self.metrics.get("solver_total_time"),
                self.metrics.get("total_execution_time"),
                self.metrics.get("time_obj_1"), 
                self.metrics.get("time_obj_2"),
                self.metrics.get("time_obj_3"), 
                self.metrics.get("time_obj_4"),
                max_weight, 
                min_weight, 
                max_discs, 
                min_discs,
                self.metrics.get("loosen_obj1"),
                self.metrics.get("loosen_obj2"),
                self.metrics.get("loosen_obj3"),
                self.metrics.get("result_obj_1"),
                self.metrics.get("result_obj_2"),
                self.metrics.get("result_obj_3"),
                self.metrics.get("result_obj_4")
            ]
        }
        
        return pd.DataFrame(report_data)

    def get_profs_results_df(self) -> pd.DataFrame:
        """
        Builds a per-professor table comparing required loads/limits against 
        the solver's assigned loads, overload, imbalance, and weight.
        """

        data: Data = self._data
        solver: CpSolver = self._solver
        results: list[dict[str, Any]] = []

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            
            min_STL_1: int = data.STL_min_ps[prof_id, 1]
            min_STL_2: int = data.STL_min_ps[prof_id, 2]
            min_ATL: int = data.ATL_min_p[prof_id]
            max_DELTA: int = data.DELTA_max_p[prof_id]
            max_TO: int = data.TO_max_p[prof_id]
            total_ATL: int = min_ATL + max_TO
            
            assigned_STL_1: int = solver.value(self.STL_ps[prof_id, 1]) \
                    if (prof_id, 1) in self.STL_ps else 0
            assigned_STL_2: int = solver.value(self.STL_ps[prof_id, 2]) \
                    if (prof_id, 2) in self.STL_ps else 0
            assigned_total_ATL: int = solver.value(self.ATL_p[prof_id]) \
                    if prof_id in self.ATL_p else 0
            
            DELTA_p: int = solver.value(self.DELTA_p[prof_id]) \
                    if prof_id in self.DELTA_p else 0
            TO_p: int = solver.value(self.TO_p[prof_id]) \
                    if prof_id in self.TO_p else 0
            N_p: int = solver.value(self.N_p[prof_id]) \
                    if prof_id in self.N_p else 0
            W_p: float = (solver.value(self.W_p[prof_id]) / self.SCALE) \
                    if prof_id in self.W_p else 0.0

            results.append({
                "Professor": prof_alias,
                "Max Imbalance": max_DELTA,
                "Min Semester 1 Teaching Load": min_STL_1,
                "Min Semester 2 Teaching Load": min_STL_2,
                "Max Annual Teaching Overload": max_TO,
                "Total Annual Teaching Load": total_ATL,
                "Average Annual Teaching Load": round(total_ATL / 2.0, 2),
                "Imbalance (∆_p)": DELTA_p,
                "Assigned Semester 1 Teaching Load (STL_p1)": assigned_STL_1,
                "Assigned Semester 2 Teaching Load (STL_p2)": assigned_STL_2,
                "Teaching Overload (TO_p)": TO_p,
                "Assigned Total Annual Teaching Load (ATL_p)": assigned_total_ATL,
                "Assigned Average Annual Teaching Load": round(assigned_total_ATL / 2.0, 2),
                "Different disciplines (N_p)": N_p,
                "Weight (W_p)": round(W_p, 2)
            })

        return pd.DataFrame(results)

    def get_distribution_results_df(self) -> pd.DataFrame:
        """
        Builds a table of every assigned class with its professor, weight, and preference, 
        sorted by professor, semester, discipline, and class number.
        """

        data: Data = self._data
        solver: CpSolver = self._solver
        results: list[dict[str, Any]] = []

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            
            for class_id in data.classes.index:
                if (class_id, prof_id) in self.x_cp \
                and solver.value(self.x_cp[class_id, prof_id]) == 1:
                    class_num, disc_id, semester = data.id_to_class[class_id]
                    disc_alias: str = data.id_to_disc[disc_id]
                    disc_h: int = data.H_d[disc_id]
                    weight: int = data.W_cp[class_id, prof_id]

                    pref: int | None = data.prof_pref[prof_id, class_id] \
                            if (prof_id, class_id) in data.prof_pref else None
                    
                    results.append({
                        "Professor": prof_alias,
                        "Semester": semester,
                        "Discipline": disc_alias,
                        "Class Number": class_num,
                        "Discipline Contact Hours (H_d)": disc_h,
                        "Weight (W_cp)": weight,
                        "Preference": pref
                    })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Professor", "Semester", "Discipline", "Class Number"])

    # === EXPORTERS & PRINTERS ===

    def print_solution(self) -> None:
        """
        Logs the assignment solution as a formatted table.
        """

        df: pd.DataFrame = self.get_assignments_df()
        self._logger.log("\n" + df.to_string(index=False))

    def export_comparison_to_csv(
            self, 
            solutions: dict[str, pd.DataFrame], 
            prefix: str = "comp"
            ) -> dict[str, Path]:
        """
        Runs the solution comparison pipeline and exports the global and professor
        comparison tables to timestamped CSV files under data/solutions.
        """
        comparison_results: dict[str, pd.DataFrame] = self.compare_solutions(solutions)

        base_directory: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = base_directory / "data" / "solutions"
        folder.mkdir(parents=True, exist_ok=True)

        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        
        global_path: Path = folder / f"{prefix}_global_{date_string}.csv"
        profs_path: Path = folder / f"{prefix}_professors_{date_string}.csv"

        comparison_results["global_comparison"].to_csv(
            global_path, index=False, encoding="utf-8-sig"
        )
        comparison_results["professors_comparison"].to_csv(
            profs_path, index=False, encoding="utf-8-sig"
        )

        self._logger.log(f"Global comparison exported to: {global_path}")
        self._logger.log(f"Professors comparison exported to: {profs_path}")

        return {
            "global_path": global_path,
            "professors_path": profs_path
        }

    def export_to_csv(self) -> None:
        """
        Writes the assignment solution to a timestamped CSV file under data/solutions.
        """

        base_directory: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = base_directory / "data" / "solutions"
        folder.mkdir(parents=True, exist_ok=True)

        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        solution_path: Path = folder / f"{date_string}.csv"

        df: pd.DataFrame = self.get_assignments_df()
        df.to_csv(solution_path, index=False, encoding='utf-8-sig')
        
        self._logger.log(f"Solution exported to CSV: {solution_path}")

    def export_to_json(self) -> None:
        """
        Writes the assignment solution to a timestamped JSON file under data/solutions.
        """
        
        base_directory: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = base_directory / "data" / "solutions"
        folder.mkdir(parents=True, exist_ok=True)

        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        solution_path: Path = folder / f"{date_string}.json"

        df: pd.DataFrame = self.get_assignments_df()
        df.to_json(solution_path, index=False)
        
        self._logger.log(f"Solution exported to JSON: {solution_path}")

    # === PRIVATE INTERNAL HELPERS ===

    def _build_variables(self) -> None:
        """
        Creates all decision, auxiliary, and derived CP-SAT variables 
        (assignments, loads, overload, imbalance, discipline count, weight).
        """
        
        data: Data = self._data
        model: CpModel = self._model

        # === Decision Variables ===
        self.x_cp: dict[tuple[Any, Any], IntVar] = {}

        # === Auxiliary Variables ===
        self.y_pd: dict[tuple[Any, Any], IntVar] = {}

        # === Derived Variables ===

        # Assigned Semester Teaching Load
        self.STL_ps: dict[tuple[Any, Any], IntVar] = {}

        # Assigned Annual Teaching Load
        self.ATL_p: dict[Any, IntVar] = {}

        # Annual Teaching Overload
        self.TO_p: dict[Any, IntVar] = {}

        # Imbalance
        self.DELTA_p: dict[Any, IntVar] = {}

        # Number of Different Disciplines
        self.N_p: dict[Any, IntVar] = {}

        # Normalized Annual Weight
        self.W_p: dict[Any, IntVar] = {}

        # Because of CP-SAT we have to scale so we don't lose precision
        W_p_num_upper_bound_scaled: int = Constants.WEIGHT_MAX * len(data.classes) * self.SCALE

        positive_ATL_profs = [p for p in data.profs.index if data.ATL_min_p[p] > 0]
        if not positive_ATL_profs:
            raise DataValidationError(["No valid professors found"])

        W_p_upper_bound_scaled = max(
            W_p_num_upper_bound_scaled // data.ATL_min_p[p] for p in positive_ATL_profs
        )

        classes_by_semester: dict[int, list[int]] = defaultdict(list)
        for class_id, semester in data.s_c.items():
            classes_by_semester[semester].append(class_id)

        def weighted_H(class_ids: list[int], prof_id: int) -> int:
            return sum(
                data.H_d[data.d_c[class_id]]
                for class_id in class_ids
                if data.W_cp.get((class_id, prof_id), 0) > Constants.WEIGHT_ZERO
            )

        for prof_id in data.profs.index:
            total_possible_ATL: int = weighted_H(list(data.classes.index), prof_id)

            for class_id in data.classes.index:
            #   self.x_cp[class_id, prof_id] = model.new_bool_var(f"x_cp[{class_id}, {prof_id}]")

                # This condition replaces (R2)
                if data.W_cp.get((class_id, prof_id), 0) > Constants.WEIGHT_ZERO:
                    self.x_cp[class_id, prof_id] = model.new_bool_var(f"x_cp[{class_id}, {prof_id}]")

            for disc_id in data.discs.index:
                self.y_pd[prof_id, disc_id] = model.new_bool_var(f"y_pd[{prof_id}, {disc_id}]")

            for semester in data.semesters:
                class_ids: list[int] = classes_by_semester[semester]
                total_possible_STL: int = weighted_H(class_ids, prof_id)

                self.STL_ps[prof_id, semester] = model.new_int_var(
                        0, 
                        total_possible_STL, 
                        f"STL_ps[{prof_id}, {semester}]"
                        )
                model.add(
                    self.STL_ps[prof_id, semester] == sum(
                        data.H_d[data.d_c[class_id]] * self.x_cp[class_id, prof_id]
                        for class_id in data.classes.index
                        if data.s_c[class_id] == semester 
                        and (class_id, prof_id) in self.x_cp
                    )
                )

            self.ATL_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"ATL_p[{prof_id}]")
            model.add(
                self.ATL_p[prof_id] == sum(
                    self.STL_ps[prof_id, semester]
                    for semester in data.semesters
                )
            )

            self.TO_p[prof_id] = model.new_int_var(
                    0, 
                    data.TO_max_p[prof_id], 
                    f"TO_p[{prof_id}]"
                    )
            model.add(self.TO_p[prof_id] == self.ATL_p[prof_id] - data.ATL_min_p[prof_id])

            self.DELTA_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"DELTA_p[{prof_id}]")
            model.add_abs_equality(self.DELTA_p[prof_id], self.STL_ps[prof_id, 1] - self.STL_ps[prof_id, 2])

            self.N_p[prof_id] = model.new_int_var(0, len(data.discs), f"N_p[{prof_id}]")
            model.add(
                self.N_p[prof_id] == sum(
                    self.y_pd[prof_id, disc_id]
                    for disc_id in data.discs.index
                )
            )

            if data.ATL_min_p[prof_id] > 0:
                numerator_scaled: IntVar = model.new_int_var(
                        0, 
                        W_p_num_upper_bound_scaled, 
                        f"W_p_num[{prof_id}]"
                        )
                model.add(
                    numerator_scaled == self.SCALE * sum(
                        data.W_cp[class_id, prof_id] * self.x_cp[class_id, prof_id]
                        for class_id in data.classes.index
                        if (class_id, prof_id) in self.x_cp
                    )
                )

                denominator: int = data.ATL_min_p[prof_id]
                self.W_p[prof_id] = model.new_int_var(0, W_p_upper_bound_scaled, f"W_p[{prof_id}]")
                model.add_division_equality(self.W_p[prof_id], numerator_scaled, denominator)

        # === Equilibrium Variables ===
        self.valid_profs: list[Any] = [
            prof_id for prof_id in data.profs.index 
            if data.ATL_min_p[prof_id] > 0 and 
            not any(excluded in data.id_to_prof[prof_id] 
            for excluded in self.EXCLUDED_PROF_TYPES)
        ]

        if len(self.valid_profs) == 0:
            raise DataValidationError(["No valid professors found"])

        self.W_max: IntVar = model.new_int_var(0, W_p_upper_bound_scaled, "W_max")
        self.W_min: IntVar = model.new_int_var(0, W_p_upper_bound_scaled, "W_min")
        model.add_max_equality(self.W_max, [self.W_p[prof_id] for prof_id in self.valid_profs])
        model.add_min_equality(self.W_min, [self.W_p[prof_id] for prof_id in self.valid_profs])

        self.N_max: IntVar = model.new_int_var(0, len(data.discs), "N_max")
        self.N_min: IntVar = model.new_int_var(0, len(data.discs), "N_min")
        model.add_max_equality(self.N_max, [self.N_p[prof_id] for prof_id in self.valid_profs])
        model.add_min_equality(self.N_min, [self.N_p[prof_id] for prof_id in self.valid_profs])

    def _build_constraints(self) -> None:
        """
        Adds all hard constraints (R1-R10) to the model: assignment rules, 
        load/overload/imbalance limits, and discipline/PDS caps.
        """

        data: Data = self._data
        model: CpModel = self._model

        # (R1) Single Assignment per class
        for class_id in data.classes.index:
            model.add_exactly_one([
                self.x_cp[class_id, prof_id] 
                for prof_id in data.profs.index
                if (class_id, prof_id) in self.x_cp
                ])

        for prof_id in data.profs.index:
            # (R2) Feasibility Restriction -- replaced by condition in x_cp variable building
            # for class_id in data.classes.index:
            #     if data.W_cp[class_id, prof_id] == Constants.WEIGHT_ZERO:
            #         model.add(self.x_cp[class_id, prof_id] == 0)

            # (R3) Min Annual Teaching Load
            model.add(self.ATL_p[prof_id] >= data.ATL_min_p[prof_id])

            # (R4) Teaching Overload Limit
            model.add(self.TO_p[prof_id] <= data.TO_max_p[prof_id])

            # (R5) Imbalance Limit
            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                model.add(self.DELTA_p[prof_id] <= data.DELTA_max_p[prof_id])

            # (R6) Determination of Discipline Assignment
            for disc_id in data.discs.index:
                disc_classes: list[IntVar] = [
                    self.x_cp[class_id, prof_id] 
                    for class_id in data.classes.index 
                    if data.d_c[class_id] == disc_id 
                    and (class_id, prof_id) in self.x_cp
                ]
                
                if disc_classes:
                    model.add_max_equality(self.y_pd[prof_id, disc_id], disc_classes)
                else:
                    model.add(self.y_pd[prof_id, disc_id] == 0)

            # (R7) Determining the Max and Min Weight
            if prof_id in self.valid_profs:
                model.add(self.W_p[prof_id] <= self.W_max)
                model.add(self.W_p[prof_id] >= self.W_min)

            # (R8) Determining the Max and Min Number of Disciplines
            if prof_id in self.valid_profs:
                model.add(self.N_p[prof_id] <= self.N_max)
                model.add(self.N_p[prof_id] >= self.N_min)

            PDS1_id: int = data.disc_to_id["PDS1"]
            PDS2_id: int = data.disc_to_id["PDS2"]

            # (R9) Limit on the Number of PDS1 and PDS2 classes Assigned to a Professor per Semester
            for semester in data.semesters:
                PDS_classes: IntVar | Literal[0] = sum(
                        self.x_cp[class_id, prof_id]
                        for class_id in data.classes.index
                        if data.s_c[class_id] == semester
                        and data.d_c[class_id] in (PDS1_id, PDS2_id)
                        and (class_id, prof_id) in self.x_cp
                        )

                model.add(PDS_classes <= data.PDS_max_def)

            # (R10) Limit on Discipline classes per Professor per Year (excluding PDS1 and PDS2)
            for disc_id in data.discs.index:
                if disc_id in (PDS1_id, PDS2_id):
                    continue

                disc_classes: list[IntVar] = [
                    self.x_cp[class_id, prof_id]
                    for class_id in data.classes.index
                    if data.d_c[class_id] == disc_id
                    and (class_id, prof_id) in self.x_cp
                ]

                model.add(sum(disc_classes) <= data.DR_max_p[prof_id])

    def _add_current_solution_as_hint(self) -> None:
        """
        Feeds the current solution's variable values back to the solver as hints for the next stage.
        """
        
        self._model.clear_hints()
        for _, variable in self.x_cp.items():
            self._model.add_hint(variable, self._solver.value(variable))
