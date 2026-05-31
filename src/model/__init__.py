from ortools.sat.python.cp_model import CpModel, CpSolver, CpSolverStatus, IntVar, OPTIMAL, FEASIBLE
from src.data.constants import Constants
from src.data import Data

class TCCModel:
    PROFESSORS_BLACK_LIST: list[str] = ["SUBST", "VOLUNT", "EXTERNO"]

    def __init__(self, data: Data):
        self._data: Data = data
        self._model: CpModel = CpModel()
        self._solver: CpSolver = CpSolver()

    def build(self) -> None:
        self._build_variables()
        self._build_constraints()

    def solve(self) -> None:
        data: Data = self._data
        model: CpModel = self._model
        solver: CpSolver = self._solver

        # Objective 1: Global satisfaction
        global_satisfaction = sum(
            self.W[p] for p in data.professors.index
            if not any(
                x in data.id_to_professor[p]
                for x in self.PROFESSORS_BLACK_LIST
            )
        )
        model.maximize(global_satisfaction)
        solver.solve(model)

        best_satisfaction = solver.value(global_satisfaction)
        model.add(global_satisfaction == best_satisfaction)
        
        # Objective 2: Balance of satisfaction
        satisfaction_balance = self.W_max - self.W_min
        model.minimize(satisfaction_balance)
        solver.solve(model)

        best_satisfaction_balance = solver.value(satisfaction_balance)
        model.add(satisfaction_balance == best_satisfaction_balance)

        # Objective 3: Global fragmentation of disciplines
        global_fragmentation = sum(
            self.N[p] for p in data.professors.index
            if not any(
                    x in data.id_to_professor[p]
                    for x in self.PROFESSORS_BLACK_LIST
                )
        )
        model.minimize(global_fragmentation)
        solver.solve(model)

        best_fragmentation = solver.value(global_fragmentation)
        model.add(global_fragmentation == best_fragmentation)

        # Objective 4: Balance of fragmentation
        fragmentation_balance = self.N_max - self.N_min
        model.minimize(fragmentation_balance)
        status: CpSolverStatus = solver.solve(model)

        if status == OPTIMAL or status == FEASIBLE:
                print(f"Maximum of objective function: {solver.objective_value}\n")
        else:
                print("No solution found.")

        print("\nStatistics")
        print(f"  status   : {solver.status_name(status)}")
        print(f"  conflicts: {solver.num_conflicts}")
        print(f"  branches : {solver.num_branches}")
        print(f"  wall time: {solver.wall_time} s")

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
        SCALE: int = 1000
        W_numerator_upper_bound_scaled: int = Constants.WEIGHT_MAX * len(data.classes) * SCALE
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
            self.U[p] = model.new_int_var(0, data.max_imbalance[p], f"U[{p}]")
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
            numerator_scaled = model.new_int_var(0, W_numerator_upper_bound_scaled, f"W_num[{p}]")
            model.add(
                numerator_scaled == SCALE * sum(
                    data.weights[t, p] * self.x[t, p]
                    for t in data.classes.index
                )
            )

            # W[p] = numerator / min annual workload of professor p
            self.W[p] = model.new_int_var(0, W_upper_bound_scaled, f"W[{p}]")
            model.add_division_equality(self.W[p], numerator_scaled, data.min_annual_workload[p])

        # === Equilibrium Variables ===

        # W max, W min ∈ R≥0
        self.W_max: IntVar = model.new_int_var(0, W_upper_bound_scaled, "W_max")
        self.W_min: IntVar = model.new_int_var(0, W_upper_bound_scaled, "W_min")
        model.add_max_equality(self.W_max, [self.W[p] for p in data.professors.index])
        model.add_min_equality(self.W_min, [self.W[p] for p in data.professors.index])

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
                if data.weights[t, p] == 0:
                    model.add(self.x[t, p] == 0)

            # (R4) Minimum annual workload
            model.add(self.CHa[p] >= data.min_annual_workload[p])

            # (R5) Excess workload limit
            model.add(self.E[p] <= data.max_annual_excess_workload[p])

            # (R6) Imbalance limit
            if data.active[p, 1] and data.active[p, 2]:
                model.add(self.U[p] <= data.max_imbalance[p])

            # (R7) Disciplines activation
            for d in data.disciplines.index:
                model.add_max_equality(self.y[p, d], [
                    self.x[t, p]
                    for t in data.classes.index
                    if data.classes_disciplines[t] == d
                ])

            # (R8) Determining the maximum and minimum weight
            if not any(
                    x in data.id_to_professor[p]
                    for x in self.PROFESSORS_BLACK_LIST
                    ):
                model.add(self.W[p] <= self.W_max)
                model.add(self.W[p] >= self.W_min)

            # (R9) Determining the maximum and minimum number of disciplines
            if not any(
                    x in data.id_to_professor[p]
                    for x in self.PROFESSORS_BLACK_LIST
                    ):
                model.add(self.N[p] <= self.N_max)
                model.add(self.N[p] >= self.N_min)

