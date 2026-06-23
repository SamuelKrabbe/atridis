from typing import Any
from pathlib import Path
from ortools.sat.python.cp_model import CpModel, CpSolver, CpSolverStatus, IntVar, LinearExpr, OPTIMAL, FEASIBLE
import pandas as pd
import time

from src.utils.exceptions import ModelStateError, DataValidationError
from src.data.constants import Constants
from src.utils.logger import ExecutionLogger
from src.data import Data


class TCCModel:
    EXCLUDED_PROFESSOR_TYPES: list[str] = ["SUBST", "VOLUNT", "EXTERNO"]
    SCALE: int = 100

    # === INITIALIZATION ===

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self._data: Data = data
        self._logger: ExecutionLogger = logger
        self._model: CpModel = CpModel()
        self._solver: CpSolver = CpSolver()

        self._start_time: float = 0.0
        self.total_solver_time: float = 0.0
        self._execution_log: list[str] = []
        self._solved_successfully: bool = False
        self.final_status: str = "Model has not been solved yet."
        self.metrics: dict[str, Any] = {}

    # === CORE PUBLIC PIPELINE ===

    def build(self) -> None:
        self._build_variables()
        self._build_constraints()

    def solve(self, solver_max_time: float = 60.0, debug_mode: bool = False) -> None:
        model: CpModel = self._model
        solver: CpSolver = self._solver

        self._start_time = time.perf_counter()
        self.total_solver_time = 0.0
        self._execution_log = []
        self._solved_successfully = False
        self.final_status = "Model has not been solved yet."
        self.metrics = {"solver_max_time": round(solver_max_time, 2)}

        self._logger.header("Initializing optimization solver")

        if solver_max_time < 40.0 or solver_max_time > 320.0:
            self._logger.log("For best results, the max solver time should be between 40s and 320s.", level="WARN")
        
        self._logger.log(f"Global max solver time configured to: {solver_max_time:.2f}s")

        solver.parameters.log_search_progress = debug_mode

        objectives: list[dict[str, Any]] = [
            {
                "key": "1", "label": "Global satisfaction", "fraction": 0.4, "scale": self.SCALE,
                "expr": lambda: sum(self.W[professor_id] for professor_id in self.valid_professors), 
                "sense": "max",
                "loosen": lambda expression, value: model.add(expression >= int(value * 0.99))
            },
            {
                "key": "2", "label": "Satisfaction balance", "fraction": 0.1, "scale": self.SCALE,
                "expr": lambda: self.W_max - self.W_min, 
                "sense": "min",
                "loosen": lambda expression, value: model.add(expression <= int(value * 1.05))
            },
            {
                "key": "3", "label": "Global fragmentation", "fraction": 0.4, "scale": 1,
                "expr": lambda: sum(self.N[professor_id] for professor_id in self.valid_professors), 
                "sense": "min",
                "loosen": lambda expression, value: model.add(expression <= value + 2)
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
            self.total_solver_time += solver.wall_time
            self.final_status = solver.status_name(status)

            if status not in (OPTIMAL, FEASIBLE):
                self._logger.log(f"Optimization aborted. No solution found for stage {objective['key']}.", level="ERROR")
                return

            best_value: float = solver.value(expression)
            result: float = best_value / objective["scale"]
            self.metrics[f"result_obj_{objective['key']}"] = round(result, 2)
            self._logger.log(f"Stage {objective['key']} optimized successfully. Value recorded: {result:.2f}")

            if objective["loosen"]:
                objective["loosen"](expression, best_value)
            
            self._add_current_solution_as_hint()

        self._solved_successfully = True

        total_duration: float = time.perf_counter() - self._start_time
        self.metrics["total_execution_time"] = round(total_duration, 2)
        self.metrics["total_solver_time"] = round(self.total_solver_time, 2)

        self._logger.header("Final statistics")
        self._logger.log(f"Status               : {self.final_status}")
        self._logger.log(f"Total solver time    : {self.total_solver_time:.2f}s")
        self._logger.log(f"Total execution time : {total_duration:.2f}s")

    # === PRIMARY PUBLIC OUTPUTS ===

    def solution(self) -> dict[str, Any]:
        if not self._solved_successfully:
            raise ModelStateError("No valid solution available: solver did not complete successfully.")

        df: pd.DataFrame = self.get_assignments_df()

        return {
            "content": df.to_csv(index=False)
        }

    def reports(self) -> dict[str, Any]:
        if not self._solved_successfully:
            raise ModelStateError("No valid solution available: solver did not complete successfully.")

        df_global: pd.DataFrame = self.get_global_results_df()
        df_professors: pd.DataFrame = self.get_professors_results_df()
        df_distribution: pd.DataFrame = self.get_distribution_results_df()

        return {
            "global_results": df_global.to_csv(index=False),
            "professors_results": df_professors.to_csv(index=False),
            "distribution_results": df_distribution.to_csv(index=False)
        }

    # === DATA ACCESSORS (DATAFRAMES) ===

    def get_assignments_df(self) -> pd.DataFrame:
        data: Data = self._data
        solver: CpSolver = self._solver
        results: list[dict[str, Any]] = []

        for class_id in data.classes.index:
            class_number, discipline_id, semester = data.id_to_class[class_id]
            discipline_alias: str = data.id_to_discipline[discipline_id]

            for professor_id in data.professors.index:
                if solver.value(self.x[class_id, professor_id]) == 1:
                    results.append({
                        "Semester": semester,
                        "Discipline": discipline_alias,
                        "Class Number": class_number,
                        "Professor": data.id_to_professor[professor_id]
                    })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Semester", "Discipline", "Class Number"])

    def get_global_results_df(self) -> pd.DataFrame:
        solver: CpSolver = self._solver
        
        try:
            max_satisfaction_weight: float | None = solver.value(self.W_max) / self.SCALE
            min_satisfaction_weight: float | None = solver.value(self.W_min) / self.SCALE
            max_disciplines: int | None = solver.value(self.N_max)
            min_disciplines: int | None = solver.value(self.N_min)
        except Exception:
            max_satisfaction_weight = None
            min_satisfaction_weight = None
            max_disciplines = None
            min_disciplines = None

        report_data: dict[str, list[Any]] = {
            "Metric": [
                "Maximum solver time (global)",
                "Maximum time obj 1", "Maximum time obj 2", "Maximum time obj 3", "Maximum time obj 4",
                "Total solver time (internal)", "Total execution time", 
                "Execution time obj 1", "Execution time obj 2", "Execution time obj 3", "Execution time obj 4",
                "Maximum satisfaction weight (W_max)", "Minimum satisfaction weight (W_min)", 
                "Maximum disciplines (N_max)", "Minimum disciplines (N_min)",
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
                self.metrics.get("total_solver_time"),
                self.metrics.get("total_execution_time"),
                self.metrics.get("time_obj_1"), 
                self.metrics.get("time_obj_2"),
                self.metrics.get("time_obj_3"), 
                self.metrics.get("time_obj_4"),
                max_satisfaction_weight, 
                min_satisfaction_weight, 
                max_disciplines, 
                min_disciplines,
                self.metrics.get("result_obj_1"),
                self.metrics.get("result_obj_2"),
                self.metrics.get("result_obj_3"),
                self.metrics.get("result_obj_4")
            ]
        }
        
        return pd.DataFrame(report_data)

    def get_professors_results_df(self) -> pd.DataFrame:
        data: Data = self._data
        solver: CpSolver = self._solver
        results: list[dict[str, Any]] = []

        for professor_id in data.professors.index:
            professor_alias: str = data.id_to_professor[professor_id]
            
            min_workload_semester_1: int = data.min_semester_workload[professor_id, 1]
            min_workload_semester_2: int = data.min_semester_workload[professor_id, 2]
            min_annual_workload: int = data.min_annual_workload[professor_id]
            max_imbalance: int = data.max_imbalance[professor_id]
            max_annual_excess_workload: int = data.max_annual_excess_workload[professor_id]
            total_annual_workload: int = min_annual_workload + max_annual_excess_workload
            
            assigned_workload_semester_1: int = solver.value(self.CH[professor_id, 1]) \
                    if (professor_id, 1) in self.CH else 0
            assigned_workload_semester_2: int = solver.value(self.CH[professor_id, 2]) \
                    if (professor_id, 2) in self.CH else 0
            assigned_total_workload_annual: int = solver.value(self.CHa[professor_id]) \
                    if professor_id in self.CHa else 0
            
            imbalance: int = solver.value(self.U[professor_id]) \
                    if professor_id in self.U else 0
            excess_workload: int = solver.value(self.E[professor_id]) \
                    if professor_id in self.E else 0
            number_of_disciplines: int = solver.value(self.N[professor_id]) \
                    if professor_id in self.N else 0
            satisfaction_weight: float = (solver.value(self.W[professor_id]) / self.SCALE) \
                    if professor_id in self.W else 0.0

            results.append({
                "Professor": professor_alias,
                "Maximum Imbalance": max_imbalance,
                "Minimum Workload Semester 1": min_workload_semester_1,
                "Minimum Workload Semester 2": min_workload_semester_2,
                "Maximum Annual Excess Workload": max_annual_excess_workload,
                "Total Annual Workload": total_annual_workload,
                "Average Annual Workload": total_annual_workload / 2.0,
                "Imbalance (U_p)": imbalance,
                "Assigned Workload Semester 1 (CH_p1)": assigned_workload_semester_1,
                "Assigned Workload Semester 2 (CH_p2)": assigned_workload_semester_2,
                "Excess Workload (E_p)": excess_workload,
                "Assigned Total Annual Workload (CH_p)": assigned_total_workload_annual,
                "Assigned Average Annual": assigned_total_workload_annual / 2.0,
                "Different Disciplines (N_p)": number_of_disciplines,
                "Satisfaction (W_p)": round(satisfaction_weight, 2)
            })

        return pd.DataFrame(results)

    def get_distribution_results_df(self) -> pd.DataFrame:
        data: Data = self._data
        solver: CpSolver = self._solver
        results: list[dict[str, Any]] = []

        for professor_id in data.professors.index:
            professor_alias: str = data.id_to_professor[professor_id]
            
            for class_id in data.classes.index:
                if solver.value(self.x[class_id, professor_id]) == 1:
                    class_number, discipline_id, semester = data.id_to_class[class_id]
                    discipline_alias: str = data.id_to_discipline[discipline_id]
                    discipline_workload: int = data.discipline_workload[discipline_id]
                    weight: int = data.weights[class_id, professor_id]

                    preference_series: pd.Series = data.preferences.loc[
                        (data.preferences[Constants.PREFERENCE_PROFESSOR] == professor_alias)
                        & (data.preferences[Constants.PREFERENCE_SEMESTER] == semester)
                        & (data.preferences[Constants.PREFERENCE_DISCIPLINE] == discipline_alias)
                        & (data.preferences[Constants.PREFERENCE_CLASS_NUMBER] == class_number),
                        Constants.PREFERENCE_VALUE
                    ]

                    if len(preference_series) > 1:
                        raise ValueError(
                            f"Duplicate preference found for "
                            f"{professor_alias=}, "
                            f"{semester=}, "
                            f"{discipline_alias=}, "
                            f"{class_number=}"
                        )

                    preference: int | None = (
                        int(preference_series.iloc[0])
                        if not preference_series.empty
                        else None
                    )
                    
                    results.append({
                        "Professor": professor_alias,
                        "Semester": semester,
                        "Discipline": discipline_alias,
                        "Class Number": class_number,
                        "Discipline Workload (CH_d)": discipline_workload,
                        "Weight (W_tp)": weight,
                        "Preference": preference
                    })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Professor", "Semester", "Discipline", "Class Number"])

    # === EXPORTERS & PRINTERS ===

    def print_solution(self) -> None:
        df: pd.DataFrame = self.get_assignments_df()
        self._logger.log("\n" + df.to_string(index=False))

    def export_to_csv(self) -> None:
        base_directory: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = base_directory / "data" / "solutions"
        folder.mkdir(parents=True, exist_ok=True)

        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        solution_path: Path = folder / f"{date_string}.csv"

        df: pd.DataFrame = self.get_assignments_df()
        df.to_csv(solution_path, index=False, encoding='utf-8-sig')
        
        self._logger.log(f"Solution exported to CSV: {solution_path}")

    def export_to_json(self) -> None:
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
        data: Data = self._data
        model: CpModel = self._model

        # === Structural Variables ===
        self.x: dict[tuple[Any, Any], IntVar] = {}

        # === Derived Variables ===
        self.y: dict[tuple[Any, Any], IntVar] = {}
        self.CH: dict[tuple[Any, Any], IntVar] = {}
        self.CHa: dict[Any, IntVar] = {}
        self.E: dict[Any, IntVar] = {}
        self.U: dict[Any, IntVar] = {}
        self.N: dict[Any, IntVar] = {}
        self.W: dict[Any, IntVar] = {}

        # Because of CP-SAT we have to scale so we don't lose precision
        weight_numerator_upper_bound_scaled: int = Constants.WEIGHT_MAX * len(data.classes) * self.SCALE
        weight_upper_bound_scaled: int = max(
            weight_numerator_upper_bound_scaled // data.min_annual_workload[professor_id]
            for professor_id in data.professors.index
            if data.min_annual_workload[professor_id] > 0
        )

        for professor_id in data.professors.index:
            max_annual_workload: int = 0

            for class_id in data.classes.index:
                self.x[class_id, professor_id] = model.new_bool_var(f"x[{class_id}, {professor_id}]")

            for discipline_id in data.disciplines.index:
                self.y[professor_id, discipline_id] = model.new_bool_var(f"y[{professor_id}, {discipline_id}]")

            for semester in data.semesters:
                max_semester_workload: int = sum(
                    data.discipline_workload[data.classes_disciplines[class_id]]
                    for class_id in data.classes.index
                    if data.classes_semesters[class_id] == semester
                )
                max_annual_workload += max_semester_workload

                self.CH[professor_id, semester] = model.new_int_var(
                        0, 
                        max_semester_workload, 
                        f"CH[{professor_id}, {semester}]"
                        )
                model.add(
                    self.CH[professor_id, semester] == sum(
                        data.discipline_workload[data.classes_disciplines[class_id]] * self.x[class_id, professor_id]
                        for class_id in data.classes.index
                        if data.classes_semesters[class_id] == semester
                    )
                )

            self.CHa[professor_id] = model.new_int_var(0, max_annual_workload, f"CHa[{professor_id}]")
            model.add(
                self.CHa[professor_id] == sum(
                    self.CH[professor_id, semester]
                    for semester in data.semesters
                )
            )

            self.E[professor_id] = model.new_int_var(
                    0, 
                    data.max_annual_excess_workload[professor_id], 
                    f"E[{professor_id}]"
                    )
            model.add(self.E[professor_id] == self.CHa[professor_id] - data.min_annual_workload[professor_id])

            self.U[professor_id] = model.new_int_var(0, max_annual_workload, f"U[{professor_id}]")
            model.add_abs_equality(self.U[professor_id], self.CH[professor_id, 1] - self.CH[professor_id, 2])

            self.N[professor_id] = model.new_int_var(0, len(data.disciplines), f"N[{professor_id}]")
            model.add(
                self.N[professor_id] == sum(
                    self.y[professor_id, discipline_id]
                    for discipline_id in data.disciplines.index
                )
            )

            if data.min_annual_workload[professor_id] > 0:
                numerator_scaled: IntVar = model.new_int_var(
                        0, 
                        weight_numerator_upper_bound_scaled, 
                        f"W_num[{professor_id}]"
                        )
                model.add(
                    numerator_scaled == self.SCALE * sum(
                        data.weights[class_id, professor_id] * self.x[class_id, professor_id]
                        for class_id in data.classes.index
                    )
                )

                denominator: int = data.min_annual_workload[professor_id]
                self.W[professor_id] = model.new_int_var(0, weight_upper_bound_scaled, f"W[{professor_id}]")
                model.add_division_equality(self.W[professor_id], numerator_scaled, denominator)

        # === Equilibrium Variables ===
        self.valid_professors: list[Any] = [
            professor_id for professor_id in data.professors.index 
            if data.min_annual_workload[professor_id] > 0 and 
            not any(excluded in data.id_to_professor[professor_id] 
            for excluded in self.EXCLUDED_PROFESSOR_TYPES)
        ]

        if len(self.valid_professors) == 0:
            raise DataValidationError(["No valid professors found"])

        self.W_max: IntVar = model.new_int_var(0, weight_upper_bound_scaled, "W_max")
        self.W_min: IntVar = model.new_int_var(0, weight_upper_bound_scaled, "W_min")
        model.add_max_equality(self.W_max, [self.W[professor_id] for professor_id in self.valid_professors])
        model.add_min_equality(self.W_min, [self.W[professor_id] for professor_id in self.valid_professors])

        self.N_max: IntVar = model.new_int_var(0, len(data.disciplines), "N_max")
        self.N_min: IntVar = model.new_int_var(0, len(data.disciplines), "N_min")
        model.add_max_equality(self.N_max, [self.N[professor_id] for professor_id in self.valid_professors])
        model.add_min_equality(self.N_min, [self.N[professor_id] for professor_id in self.valid_professors])

    def _build_constraints(self) -> None:
        data: Data = self._data
        model: CpModel = self._model

        # (R1) Single assignment per class
        for class_id in data.classes.index:
            model.add_exactly_one([self.x[class_id, professor_id] for professor_id in data.professors.index])

        for professor_id in data.professors.index:
            # (R2) Feasibility restriction
            for class_id in data.classes.index:
                if data.weights[class_id, professor_id] == Constants.WEIGHT_ZERO:
                    model.add(self.x[class_id, professor_id] == 0)

            # (R3) Minimum annual workload
            model.add(self.CHa[professor_id] >= data.min_annual_workload[professor_id])

            # (R4) Excess workload limit
            model.add(self.E[professor_id] <= data.max_annual_excess_workload[professor_id])

            # (R5) Imbalance limit
            if data.active[professor_id, 1] and data.active[professor_id, 2]:
                model.add(self.U[professor_id] <= data.max_imbalance[professor_id])

            # (R6) Disciplines activation
            for discipline_id in data.disciplines.index:
                discipline_classes: list[IntVar] = [
                    self.x[class_id, professor_id] 
                    for class_id in data.classes.index 
                    if data.classes_disciplines[class_id] == discipline_id
                ]
                
                if discipline_classes:
                    model.add_max_equality(self.y[professor_id, discipline_id], discipline_classes)
                else:
                    model.add(self.y[professor_id, discipline_id] == 0)

            # (R7) Determining the maximum and minimum weight
            if professor_id in self.valid_professors:
                model.add(self.W[professor_id] <= self.W_max)
                model.add(self.W[professor_id] >= self.W_min)

            # (R8) Determining the maximum and minimum number of disciplines
            if professor_id in self.valid_professors:
                model.add(self.N[professor_id] <= self.N_max)
                model.add(self.N[professor_id] >= self.N_min)

    def _add_current_solution_as_hint(self) -> None:
        self._model.clear_hints()
        for _, variable in self.x.items():
            self._model.add_hint(variable, self._solver.value(variable))

