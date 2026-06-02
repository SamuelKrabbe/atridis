import os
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

    def build(self) -> None:
        self._build_variables()
        self._build_constraints()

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

            # Numerator: Σ W_tp * x_tp
            numerator_scaled: IntVar = model.new_int_var(0, W_numerator_upper_bound_scaled, f"W_num[{p}]")
            model.add(
                numerator_scaled == self.SCALE * sum(
                    data.weights[t, p] * self.x[t, p]
                    for t in data.classes.index
                )
            )

            # Denominator: CH_p^min (can be 0, so we fallback to 1)
            denominator: int = data.min_annual_workload[p] if data.min_annual_workload[p] > 0 else 1

            # W[p] = numerator / effective min annual workload of professor p
            self.W[p] = model.new_int_var(0, W_upper_bound_scaled, f"W[{p}]")
            model.add_division_equality(self.W[p], numerator_scaled, denominator)

            # if data.min_annual_workload[p] > 0:
            #     model.add_division_equality(self.W[p], numerator_scaled, data.min_annual_workload[p])
            # else:
            #     model.add(self.W[p] == 0)

        # === Equilibrium Variables ===

        valid_professors: list = [
            p for p in data.professors.index 
            if not any(x in data.id_to_professor[p] for x in self.PROFESSORS_BLACK_LIST)
        ]

        # W max, W min ∈ R≥0
        self.W_max: IntVar = model.new_int_var(0, W_upper_bound_scaled, "W_max")
        self.W_min: IntVar = model.new_int_var(0, W_upper_bound_scaled, "W_min")
        model.add_max_equality(self.W_max, [self.W[p] for p in valid_professors])
        model.add_min_equality(self.W_min, [self.W[p] for p in valid_professors])

        # N max, N min ∈ Z≥0
        self.N_max: IntVar = model.new_int_var(0, len(data.disciplines), "N_max")
        self.N_min: IntVar = model.new_int_var(0, len(data.disciplines), "N_min")
        model.add_max_equality(self.N_max, [self.N[p] for p in data.professors.index])
        model.add_min_equality(self.N_min, [self.N[p] for p in data.professors.index])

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
            if not any(
                    x in data.id_to_professor[p]
                    for x in self.PROFESSORS_BLACK_LIST
                    ):
                model.add(self.W[p] <= self.W_max)
                model.add(self.W[p] >= self.W_min)

            # (R8) Determining the maximum and minimum number of disciplines
            if not any(
                    x in data.id_to_professor[p]
                    for x in self.PROFESSORS_BLACK_LIST
                    ):
                model.add(self.N[p] <= self.N_max)
                model.add(self.N[p] >= self.N_min)

    def _add_current_solution_as_hint(self) -> None:
        self._model.clear_hints()
        for _, var in self.x.items():
            self._model.add_hint(var, self._solver.value(var))

    def solve(self, global_max_time: float = float(os.getenv("GLOBAL_MAX_TIME", 60.0)), debug: bool = False) -> None:
        data = self._data
        model = self._model
        solver = self._solver

        self.total_solver_time: float = 0.0

        if global_max_time < 40.0:
            print("\n=> WARNING: For best results, Global Max Time should be at least 40.00s")

        print(f"\n=> Global Max Time: {global_max_time:.2f}s")

        solver.parameters.log_search_progress = debug

        start_total_time: float = time.perf_counter()

        def solve_stage(label: str, stage_max_time: float) -> CpSolverStatus:
            self.total_solver_time
            elapsed: float = time.perf_counter() - start_total_time
            remaining_global: float = global_max_time - elapsed
            
            actual_max_time: float = min(stage_max_time, remaining_global)
            solver.parameters.max_time_in_seconds = max(1.0, actual_max_time)

            print(f"\n=> Solving {label} (Stage Max Time: {solver.parameters.max_time_in_seconds:.2f}s)")
            
            res_status: CpSolverStatus = solver.solve(model)
            self.total_solver_time += solver.wall_time
            return res_status

        # Objective 1: Global Satisfaction
        global_satisfaction: int = sum(
            self.W[p] for p in data.professors.index
            if not any(x in data.id_to_professor[p] for x in self.PROFESSORS_BLACK_LIST)
        )
        model.maximize(global_satisfaction)
        status: CpSolverStatus = solve_stage("Objective 1: Global Satisfaction", global_max_time * 0.4)
        self.final_status = solver.status_name(status)

        if status in [OPTIMAL, FEASIBLE]:
            best_value: int = solver.value(global_satisfaction)
            model.add(global_satisfaction >= int(best_value * 0.99))
            # model.add(global_satisfaction == best_value)

            print(f"=> Objective 1 value: {best_value / self.SCALE}")
            self._add_current_solution_as_hint()
        else:
            print("=> No solution found for Objective 1")
            return

        # Objective 2: Balance of Satisfaction
        satisfaction_balance: LinearExpr = self.W_max - self.W_min
        model.minimize(satisfaction_balance)
        status: CpSolverStatus = solve_stage("Objective 2: Satisfaction Balance", global_max_time * 0.1)
        self.final_status = solver.status_name(status)

        if status in [OPTIMAL, FEASIBLE]:
            best_value: int = solver.value(satisfaction_balance)
            model.add(satisfaction_balance <= int(best_value * 1.05))
            # model.add(satisfaction_balance == best_value)

            print(f"=> Objective 2 value: {best_value / self.SCALE}")
            self._add_current_solution_as_hint()
        else:
            print("=> No solution found for Objective 2")
            return

        # Objective 3: Global Fragmentation
        global_fragmentation: int = sum(
            self.N[p] for p in data.professors.index
            if not any(x in data.id_to_professor[p] for x in self.PROFESSORS_BLACK_LIST)
        )
        model.minimize(global_fragmentation)
        status: CpSolverStatus = solve_stage("Objective 3: Global Fragmentation", global_max_time * 0.4)
        self.final_status = solver.status_name(status)

        if status in [OPTIMAL, FEASIBLE]:
            best_value: int = solver.value(global_fragmentation)
            model.add(global_fragmentation <= (best_value + 2))
            # model.add(global_fragmentation == best_value)

            print(f"=> Objective 3 value: {best_value}")
            self._add_current_solution_as_hint()
        else:
            print("=> No solution found for Objective 3")
            return

        # Objective 4: Balance of Fragmentation
        fragmentation_balance: LinearExpr = self.N_max - self.N_min
        model.minimize(fragmentation_balance)
        status = solve_stage("Objective 4: Fragmentation Balance", global_max_time * 0.1)
        self.final_status = solver.status_name(status)

        if status in [OPTIMAL, FEASIBLE]:
            print(f"=> Objective 4 value: {solver.value(fragmentation_balance)}")
        else:
            print("=> No solution found for Objective 4")
            return

        total_duration: float = time.perf_counter() - start_total_time
        print("\n=> FINAL STATISTICS")
        print(f"    Final Status         : {self.final_status}")
        print(f"    Total Solver Time    : {self.total_solver_time:.2f} s")
        print(f"    Total Execution Time : {total_duration:.2f} s")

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
