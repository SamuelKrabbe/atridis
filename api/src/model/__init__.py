from pathlib import Path
from ortools.sat.python.cp_model import CpModel, CpSolver, CpSolverStatus, IntVar, OPTIMAL, FEASIBLE, LinearExpr
import pandas as pd
import time

from src.data.constants import Constants
from src.data import Data

class TCCModel:
    PROFESSORS_BLACK_LIST: list[str] = ["SUBST", "VOLUNT", "EXTERNO"]
    SCALE: int = 100

    def __init__(self, data: Data) -> None:
        self._data: Data = data
        self._model: CpModel = CpModel()
        self._solver: CpSolver = CpSolver()
        self.final_status: str = "Model has not been solved yet"
        self._execution_log: list[str] = []
        self.metrics: dict = {}

    def build(self) -> None:
        self._build_variables()
        self._build_constraints()

    def _log(self, message: str) -> None:
        self._execution_log.append(message)
        print(message)

    def _build_variables(self) -> None:
        data: Data = self._data
        model: CpModel = self._model

        # === Structural Variables ===

        # xtp ∈ {0, 1} ∀t ∈ T, p ∈ P 
        # with: xtp = 1 if class t is assigned to professor p
        self.x: dict = {}

        # === Derived Variables ===

        # ypd ∈ {0, 1} ∀p ∈ P, d ∈ D 
        # with: ypd = 1 if professor p has at least one class of discipline d assigned to him
        self.y: dict = {}

        # CHps ∈ Z≥0 ∀p ∈ P, s ∈ S 
        self.CH: dict = {}

        # CHp ∈ Z≥0 ∀p ∈ P 
        self.CHa: dict = {}

        # Ep ∈ Z≥0 ∀p ∈ P 
        self.E: dict = {}

        # Up ∈ Z≥0 ∀p ∈ P
        self.U: dict = {}

        # Np ∈ Z≥0 ∀p ∈ P 
        self.N: dict = {}

        # Wp ∈ R≥0 ∀p ∈ P
        self.W: dict = {}

        # Because of CP-SAT we have to scale so we don't lose precision
        W_numerator_upper_bound_scaled: int = Constants.WEIGHT_MAX * len(data.classes) * self.SCALE
        W_upper_bound_scaled: int = max(
            W_numerator_upper_bound_scaled // data.min_annual_workload[p]
            for p in data.professors.index
            if data.min_annual_workload[p] > 0
        )

        for p in data.professors.index:
            max_annual_workload: int = 0

            for t in data.classes.index:
                self.x[t, p] = model.new_bool_var(f"x[{t}, {p}]")

            for d in data.disciplines.index:
                self.y[p, d] = model.new_bool_var(f"y[{p}, {d}]")

            for s in data.semesters:

                # Sum classes' workload if in semester
                max_semester_workload = sum(
                        data.discipline_workload[data.classes_disciplines[t]]
                        for t in data.classes.index
                        if data.classes_semesters[t] == s
                        )
                max_annual_workload += max_semester_workload

                # Create 0 <= CHps <= max semester s workload of professor p
                self.CH[p, s] = model.new_int_var(0, max_semester_workload, f"CH[{p}, {s}]")
                model.add(
                        self.CH[p, s] == sum(
                            data.discipline_workload[data.classes_disciplines[t]] * self.x[t, p]
                            for t in data.classes.index
                            if data.classes_semesters[t] == s
                            )
                        )

            # Create 0 <= CHp <= max annual workload of professor p
            self.CHa[p] = model.new_int_var(0, max_annual_workload, f"CHa[{p}]")
            model.add(
                    self.CHa[p] == sum(
                        self.CH[p, s]
                        for s in data.semesters
                        )
                    )

            # Create 0 <= Ep <= max annual excess workload of professor p
            self.E[p] = model.new_int_var(0, data.max_annual_excess_workload[p], f"E[{p}]")
            # Ep = CHp − CH_p^min 
            model.add(self.E[p] == self.CHa[p] - data.min_annual_workload[p])

            # Create 0 <= Up <= max imbalance of professor p
            self.U[p] = model.new_int_var(0, max_annual_workload, f"U[{p}]")
            # Up = |CHp1 − CHp2| 
            model.add_abs_equality(self.U[p], self.CH[p, 1] - self.CH[p, 2])

            # Create 0 <= Np <= max number of disciplines
            self.N[p] = model.new_int_var(0, len(data.disciplines), f"N[{p}]")
            model.add(
                    self.N[p] == sum(
                        self.y[p, d]
                        for d in data.disciplines.index
                        )
                    )

            if data.min_annual_workload[p] > 0:
                # Numerator: Σ W_tp * x_tp
                numerator_scaled: IntVar = model.new_int_var(0, W_numerator_upper_bound_scaled, f"W_num[{p}]")
                model.add(
                    numerator_scaled == self.SCALE * sum(
                        data.weights[t, p] * self.x[t, p]
                        for t in data.classes.index
                    )
                )

                # Denominator: CH_p^min
                denominator: int = data.min_annual_workload[p]

                # W[p] = numerator / min annual workload of professor p
                self.W[p] = model.new_int_var(0, W_upper_bound_scaled, f"W[{p}]")
                model.add_division_equality(self.W[p], numerator_scaled, denominator)

        # === Equilibrium Variables ===

        self.valid_professors: list = [
            p for p in data.professors.index 
            if data.min_annual_workload[p] > 0 and \
                    not any(x in data.id_to_professor[p] for x in self.PROFESSORS_BLACK_LIST)
        ]

        # W max, W min ∈ R≥0
        self.W_max: IntVar = model.new_int_var(0, W_upper_bound_scaled, "W_max")
        self.W_min: IntVar = model.new_int_var(0, W_upper_bound_scaled, "W_min")
        model.add_max_equality(self.W_max, [self.W[p] for p in self.valid_professors])
        model.add_min_equality(self.W_min, [self.W[p] for p in self.valid_professors])

        # N max, N min ∈ Z≥0
        self.N_max: IntVar = model.new_int_var(0, len(data.disciplines), "N_max")
        self.N_min: IntVar = model.new_int_var(0, len(data.disciplines), "N_min")
        model.add_max_equality(self.N_max, [self.N[p] for p in self.valid_professors])
        model.add_min_equality(self.N_min, [self.N[p] for p in self.valid_professors])

    def _build_constraints(self) -> None:
        data: Data = self._data
        model: CpModel = self._model

        # (R1) Single assignment per class
        for t in data.classes.index:
            model.add_exactly_one([self.x[t, p] for p in data.professors.index])

        for p in data.professors.index:

            # (R2) Feasibility restriction
            for t in data.classes.index:
                if data.weights[t, p] == Constants.WEIGHT_ZERO:
                    model.add(self.x[t, p] == 0)

            # (R3) Minimum annual workload
            model.add(self.CHa[p] >= data.min_annual_workload[p])

            # (R4) Excess workload limit
            model.add(self.E[p] <= data.max_annual_excess_workload[p])

            # (R5) Imbalance limit
            if data.active[p, 1] and data.active[p, 2]:
                model.add(self.U[p] <= data.max_imbalance[p])

            # (R6) Disciplines activation
            for d in data.disciplines.index:
                d_classes: list = [
                    self.x[t, p] 
                    for t in data.classes.index 
                    if data.classes_disciplines[t] == d
                ]
                
                if d_classes:
                    model.add_max_equality(self.y[p, d], d_classes)
                else:
                    # If there are no classes for this discipline, the professor can't teach it
                    model.add(self.y[p, d] == 0)

            # (R7) Determining the maximum and minimum weight
            if p in self.valid_professors:
                model.add(self.W[p] <= self.W_max)
                model.add(self.W[p] >= self.W_min)

            # (R8) Determining the maximum and minimum number of disciplines
            if p in self.valid_professors:
                model.add(self.N[p] <= self.N_max)
                model.add(self.N[p] >= self.N_min)

    def _add_current_solution_as_hint(self) -> None:
        self._model.clear_hints()
        for _, var in self.x.items():
            self._model.add_hint(var, self._solver.value(var))

    def solve(self, solver_max_time: float = 60.0, debug: bool = False) -> None:
        model: CpModel = self._model
        solver: CpSolver = self._solver
        self._execution_log = []
        self.total_solver_time: float = 0.0
        self.metrics = {"Solver Max Time": solver_max_time}

        if solver_max_time < 40.0  and solver_max_time > 320.0:
            self._log("\n=> WARNING: For best results, Solver Max Time should be between 40s and 320s.")
        self._log(f"\n=> Solver Max Time: {solver_max_time:.3f}s")

        solver.parameters.log_search_progress = debug
        start_total_time = time.perf_counter()

        objectives = [
            {"key": "1", "label": "Global Satisfaction", "fraction": 0.4, "scale": self.SCALE,
             "expr": lambda: sum(self.W[p] for p in self.valid_professors), "sense": "max",
             "loosen": lambda expr, v: model.add(expr >= int(v * 0.99))},
            {"key": "2", "label": "Satisfaction Balance", "fraction": 0.1, "scale": self.SCALE,
             "expr": lambda: self.W_max - self.W_min, "sense": "min",
             "loosen": lambda expr, v: model.add(expr <= int(v * 1.05))},
            {"key": "3", "label": "Global Fragmentation", "fraction": 0.4, "scale": 1,
             "expr": lambda: sum(self.N[p] for p in self.valid_professors), "sense": "min",
             "loosen": lambda expr, v: model.add(expr <= v + 2)},
            {"key": "4", "label": "Fragmentation Balance", "fraction": 0.1, "scale": 1,
             "expr": lambda: self.N_max - self.N_min, "sense": "min", "loosen": None},
        ]

        for obj in objectives:
            expr = obj["expr"]()
            (model.maximize if obj["sense"] == "max" else model.minimize)(expr)

            elapsed = time.perf_counter() - start_total_time
            stage_time = max(1.0, min(solver_max_time * obj["fraction"], solver_max_time - elapsed))
            solver.parameters.max_time_in_seconds = stage_time

            self.metrics[f"Max Time Obj {obj['key']}"] = stage_time
            self._log(f"\n=> Solving Objective {obj['key']}: {obj['label']} "
                      f"(Stage Max Time: {stage_time:.2f}s)")

            stage_start = time.perf_counter()
            status = solver.solve(model)

            self.metrics[f"Time Obj {obj['key']}"] = time.perf_counter() - stage_start
            self.total_solver_time += solver.wall_time
            self.final_status = solver.status_name(status)

            if status not in (OPTIMAL, FEASIBLE):
                self._log(f"=> No solution found for Objective {obj['key']}")
                return

            best_value = solver.value(expr)
            result = best_value / obj["scale"]
            self.metrics[f"Result Obj {obj['key']}"] = result
            self._log(f"=> Objective {obj['key']} value: {result}")

            if obj["loosen"]:
                obj["loosen"](expr, best_value)
            self._add_current_solution_as_hint()

        total_duration = time.perf_counter() - start_total_time
        self.metrics["Total Execution Time"] = total_duration
        self.metrics["Total Solver Time"] = self.total_solver_time

        self._log("\n=> FINAL STATISTICS")
        self._log(f"    Final Status         : {self.final_status}")
        self._log(f"    Total Solver Time    : {self.total_solver_time:.2f} s")
        self._log(f"    Total Execution Time : {total_duration:.2f} s")

    def get_assignments_df(self) -> pd.DataFrame:
        data: Data = self._data
        solver: CpSolver = self._solver
        results: list = []

        for t in data.classes.index:
            class_number, disc_id, semester = data.id_to_class[t]
            discipline_alias: str = data.id_to_discipline[disc_id]

            for p in data.professors.index:
                if solver.value(self.x[t, p]) == 1:
                    results.append({
                        "Semestre": semester,
                        "Disciplina": discipline_alias,
                        "Turma": class_number,
                        "Professor": data.id_to_professor[p]
                        })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Semestre", "Disciplina", "Turma"])

    def print_solution(self) -> None:
        df: pd.DataFrame = self.get_assignments_df()
        print()
        print(df.to_string(index=False))

    def export_to_csv(self) -> None:
        BASE_DIR: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = BASE_DIR / "data" / "solutions"

        folder.mkdir(parents=True, exist_ok=True)

        date_str: str = time.strftime("%Y_%m_%d_%H%M%S")
        solution_path: Path = folder / f"{date_str}.csv"

        df: pd.DataFrame = self.get_assignments_df()
        df.to_csv(solution_path, index=False, encoding='utf-8-sig')
        
        print(f"\n=> Solution exported to: {solution_path}")

    def export_to_json(self) -> None:
        BASE_DIR: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = BASE_DIR / "data" / "solutions"

        folder.mkdir(parents=True, exist_ok=True)

        date_str: str = time.strftime("%Y_%m_%d_%H%M%S")
        solution_path: Path = folder / f"{date_str}.json"

        df: pd.DataFrame = self.get_assignments_df()
        df.to_json(solution_path, index=False)
        
        print(f"\n=> Solution exported to: {solution_path}")

    def solution(self, output_format: str = "csv") -> dict:
        df = self.get_assignments_df()

        match output_format.lower():
            case "csv":
                return {
                    "format": "csv",
                    "content": df.to_csv(index=False)
                }

            case "json":
                return {
                    "format": "json",
                    "content": df.to_dict(orient="records")
                }

            case _:
                raise ValueError(
                    f"Unsupported format '{output_format}'. "
                    "Supported formats: csv, json."
                )

    def execution_log(self) -> list[str]:
        return self._execution_log

    def get_global_results_df(self) -> pd.DataFrame:
        solver: CpSolver = self._solver
        
        try:
            w_max = solver.value(self.W_max) / self.SCALE
            w_min = solver.value(self.W_min) / self.SCALE
            n_max = solver.value(self.N_max)
            n_min = solver.value(self.N_min)
        except Exception:
            w_max, w_min, n_max, n_min = None, None, None, None

        report_data = {
            "Metric": [
                "Max solver time (global)",
                "Max time Obj 1", "Max time Obj 2", "Max time Obj 3", "Max time Obj 4",
                "Total execution time", "Total solver time (internal)",
                "Execution time Obj 1", "Execution time Obj 2", "Execution time Obj 3", "Execution time Obj 4",
                "W_max", "W_min", "N_max", "N_min",
                "Result Obj 1 (Global Satisfaction)",
                "Result Obj 2 (Satisfaction Balance)",
                "Result Obj 3 (Global Fragmentation)",
                "Result Obj 4 (Fragmentation Balance)"
            ],
            "Value": [
                self.metrics.get("Max solver time (global)"),
                self.metrics.get("Max time Obj 1 (Satisfaction)"),
                self.metrics.get("Max time Obj 2 (Satisfaction Bal.)"),
                self.metrics.get("Max time Obj 3 (Fragmentation)"),
                self.metrics.get("Max time Obj 4 (Fragmentation Bal.)"),
                self.metrics.get("Total execution time"),
                self.metrics.get("Total solver time (internal)"),
                self.metrics.get("Time Obj 1"), self.metrics.get("Time Obj 2"),
                self.metrics.get("Time Obj 3"), self.metrics.get("Time Obj 4"),
                w_max, w_min, n_max, n_min,
                self.metrics.get("Result Obj 1"),
                self.metrics.get("Result Obj 2"),
                self.metrics.get("Result Obj 3"),
                self.metrics.get("Result Obj 4")
            ]
        }
        
        return pd.DataFrame(report_data)

    def get_professors_results_df(self) -> pd.DataFrame:
        """Generates the individual metrics report for each professor."""
        data = self._data
        solver = self._solver
        results = []

        for p in data.professors.index:
            prof_name = data.id_to_professor[p]
            
            # Assigned Workload (CH)
            ch_sem1 = solver.value(self.CH[p, 1]) if (p, 1) in self.CH else 0
            ch_sem2 = solver.value(self.CH[p, 2]) if (p, 2) in self.CH else 0
            ch_total_assigned = solver.value(self.CHa[p]) if p in self.CHa else 0
            
            # Minimum Workload (Note: original data only has 'min_annual_workload')
            ch_min_annual = data.min_annual_workload[p]
            
            # Derived variables
            imbalance = solver.value(self.U[p]) if p in self.U else 0
            excess = solver.value(self.E[p]) if p in self.E else 0
            num_disciplines = solver.value(self.N[p]) if p in self.N else 0
            w_p = (solver.value(self.W[p]) / self.SCALE) if p in self.W else 0

            results.append({
                "Professor": prof_name,
                "Min Annual Workload (CH)": ch_min_annual,
                "Assigned Workload Sem 1": ch_sem1,
                "Assigned Workload Sem 2": ch_sem2,
                "Assigned Workload Annual": ch_total_assigned,
                "Assigned Average Annual": ch_total_assigned / 2.0,
                "Imbalance": imbalance,
                "Excess Workload": excess,
                "Different Disciplines (N_p)": num_disciplines,
                "Satisfaction (W_p)": w_p
            })

        return pd.DataFrame(results)

    def get_distribution_results_df(self) -> pd.DataFrame:
        """Generates the detailed distribution report for classes per professor."""
        data: Data = self._data
        solver: CpSolver = self._solver
        results: list = []

        for p in data.professors.index:
            prof_name = data.id_to_professor[p]
            
            for t in data.classes.index:
                if solver.value(self.x[t, p]) == 1:
                    class_number, disc_id, semester = data.id_to_class[t]
                    discipline_alias = data.id_to_discipline[disc_id]
                    ch_class = data.discipline_workload[disc_id]
                    weight = data.weights[t, p]
                    # preference: int = data.preferences
                    
                    results.append({
                        "Professor": prof_name,
                        "Semester": semester,
                        "Discipline": discipline_alias,
                        "Class": class_number,
                        "Workload (CH)": ch_class,
                        "Weight (W)": weight,
                        # "Preference": preference
                    })

        df = pd.DataFrame(results)
        return df.sort_values(by=["Professor", "Semester", "Discipline", "Class"])

    def reports(self, output_format: str = "csv") -> dict:
        df_global = self.get_global_results_df()
        df_professors = self.get_professors_results_df()
        df_distribution = self.get_distribution_results_df()

        match output_format.lower():
            case "csv":
                return {
                    "global_results": df_global.to_csv(index=False),
                    "professors_results": df_professors.to_csv(index=False),
                    "distribution_results": df_distribution.to_csv(index=False)
                }
            case "json":
                return {
                    "global_results": df_global.to_dict(orient="records"),
                    "professors_results": df_professors.to_dict(orient="records"),
                    "distribution_results": df_distribution.to_dict(orient="records")
                }
            case _:
                raise ValueError(
                    f"Unsupported format '{output_format}'. Must be 'csv' or 'json'."
                )
