import time
from collections import defaultdict
from typing import Any, cast

from ortools.sat.python.cp_model import (
    FEASIBLE,
    INFEASIBLE,
    OPTIMAL,
    UNKNOWN,
    CpModel,
    CpSolver,
    CpSolverStatus,
    IntVar,
    LinearExpr,
)

from src.data import Data
from src.data.constants import Constants
from src.utils.exceptions import (
    DataValidationError,
    ModelInfeasibleError,
    ModelStateError,
    SolverTimeLimitError,
)
from src.utils.logger import ExecutionLogger


class TCCModel:
    """
    Builds and solves the CP-SAT assignment model in 4 sequential lexicographic stages
    (global satisfaction, satisfaction balance, global fragmentation, fragmentation balance).
    Each stage's optimum is locked in, within a tolerance, before the next stage runs, so a
    lower-priority objective can never undo a higher-priority one.
    """

    # Substitutes/volunteers/external hires carry no base workload obligation, so they're
    # excluded from the fairness objectives (W_max/W_min, N_max/N_min) below.
    EXCLUDED_PROF_TYPES: list[str] = ["SUBST", "VOLUNT", "EXTERNO"]
    # CP-SAT is integer-only; scaling preserves 2 decimal places when W_p divides a
    # weighted sum by ATL_min_p.
    SCALE: int = 100

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self.data: Data = data
        self.logger: ExecutionLogger = logger
        self.model: CpModel = CpModel()
        self.solver: CpSolver = CpSolver()

        self.start_time: float = 0.0
        self.solver_total_time: float = 0.0
        self.solved_successfully: bool = False
        self.final_status: str = "Model has not been solved yet."
        self.metrics: dict[str, Any] = {}

        # Variables will be populated in build()
        self.x_cp: dict[tuple[Any, Any], IntVar] = {}
        self.y_pd: dict[tuple[Any, Any], IntVar] = {}
        self.STL_ps: dict[tuple[Any, Any], IntVar] = {}
        self.ATL_p: dict[Any, IntVar] = {}
        self.TO_p: dict[Any, IntVar] = {}
        self.DELTA_p: dict[Any, IntVar] = {}
        self.N_p: dict[Any, IntVar] = {}
        self.W_p: dict[Any, IntVar] = {}
        self.valid_profs: list[Any] = []
        self.frag_profs: list[Any] = []
        self.W_max: IntVar = cast(IntVar, None)
        self.W_min: IntVar = cast(IntVar, None)
        self.N_max: IntVar = cast(IntVar, None)
        self.N_min: IntVar = cast(IntVar, None)

    def build(self) -> None:
        """Creates all decision variables and hard constraints (R1-R10). Must run before solve()."""
        self._build_variables()
        self._build_constraints()

    def solve(
        self, solver_max_time: float, solver_debug_mode: bool,
        loosen_obj1: float, loosen_obj2: float, loosen_obj3: int
    ) -> None:
        """
        Solves the 4 objectives in priority order, splitting solver_max_time across stages
        by a fixed fraction. After each stage, its optimum is fixed as a constraint for the
        remaining stages -- loosened by loosen_obj{1,2,3} so a later, lower-priority objective
        has room to move without silently regressing an earlier one.
        """
        model: CpModel = self.model
        solver: CpSolver = self.solver

        self.start_time = time.perf_counter()
        self.solver_total_time = 0.0
        self.solved_successfully = False
        self.final_status = "Model has not been solved yet."
        self.metrics = {
            "solver_max_time": round(solver_max_time, 2),
            "loosen_obj1": round((1 - loosen_obj1) * 100, 2),
            "loosen_obj2": round((loosen_obj2 - 1) * 100, 2),
            "loosen_obj3": loosen_obj3
        }

        self.logger.header("Initializing Optimization Solver")
        self.logger.log(f"Solver max time set to: {solver_max_time:.2f}s")
        solver.parameters.log_search_progress = solver_debug_mode

        objectives: list[dict[str, Any]] = [
            {
                "key": "1", "label": "Global satisfaction", "fraction": 0.4, "scale": self.SCALE,
                "expr": lambda: sum(self.W_p[prof_id] for prof_id in self.valid_profs),
                "sense": "max",
                "loosen": lambda expr, val: model.add(expr >= int(val * loosen_obj1))
            },
            {
                "key": "2", "label": "Satisfaction balance", "fraction": 0.1, "scale": self.SCALE,
                "expr": lambda: self.W_max - self.W_min, "sense": "min",
                "loosen": lambda expr, val: model.add(expr <= int(val * loosen_obj2))
            },
            {
                "key": "3", "label": "Global fragmentation", "fraction": 0.4, "scale": 1,
                "expr": lambda: sum(self.N_p[prof_id] for prof_id in self.frag_profs),
                "sense": "min",
                "loosen": lambda expr, val: model.add(expr <= val + loosen_obj3)
            },
            {
                "key": "4", "label": "Fragmentation balance", "fraction": 0.1, "scale": 1,
                "expr": lambda: self.N_max - self.N_min, "sense": "min", "loosen": None
            },
        ]

        for objective in objectives:
            expression: LinearExpr = objective["expr"]()
            if objective["sense"] == "max":
                model.maximize(expression)
            else:
                model.minimize(expression)

            elapsed_time: float = time.perf_counter() - self.start_time
            stage_time: float = max(
                1.0, min(solver_max_time * objective["fraction"], solver_max_time - elapsed_time)
            )
            solver.parameters.max_time_in_seconds = stage_time

            self.metrics[f"max_time_obj_{objective['key']}"] = round(stage_time, 2)
            self.logger.log(
                f"Solving stage {objective['key']}/{len(objectives)}: {objective['label']} "
                f"({stage_time:.2f}s allocated)"
            )

            stage_start_time: float = time.perf_counter()
            status: CpSolverStatus = solver.solve(model)

            self.metrics[f"time_obj_{objective['key']}"] = round(
                time.perf_counter() - stage_start_time, 2
            )
            self.solver_total_time += solver.wall_time
            self.final_status = solver.status_name(status)

            if status not in (OPTIMAL, FEASIBLE):
                if status == INFEASIBLE:
                    violations = self._diagnose_infeasibility()
                    if violations:
                        msg = (
                            f"Stage {objective['key']} failed: Model is INFEASIBLE. "
                            f"Conflicting hard constraint(s): " + " | ".join(violations)
                        )
                    else:
                        msg = f"Stage {objective['key']} failed: Model is INFEASIBLE."
                    self.logger.log(msg, level="ERROR")
                    raise ModelInfeasibleError(msg)
                elif status == UNKNOWN:
                    msg = (
                        f"Stage {objective['key']} failed: "
                        f"Solver timed out after {stage_time:.2f}s."
                    )
                    self.logger.log(msg, level="ERROR")
                    raise SolverTimeLimitError(msg)
                else:
                    raise ModelStateError(
                        f"Stage {objective['key']} terminated with status: {self.final_status}."
                    )

            best_value: float = solver.value(expression)
            result: float = best_value / objective["scale"]

            self.metrics[f"result_obj_{objective['key']}"] = round(result, 2)
            if objective["key"] == "3" or objective["key"] == "4":
                self.metrics[f"result_obj_{objective['key']}"] = int(result)

            self.logger.log(
                f"Stage {objective['key']} optimized successfully. Value recorded: {result:.2f}"
            )

            if objective["loosen"]:
                objective["loosen"](expression, best_value)

            self._add_current_solution_as_hint()

        self.solved_successfully = True
        total_duration: float = time.perf_counter() - self.start_time
        self.metrics["total_execution_time"] = round(total_duration, 2)
        self.metrics["solver_total_time"] = round(self.solver_total_time, 2)

        self.logger.header("Final Statistics")
        self.logger.log(f"Status               : {self.final_status}")
        self.logger.log(f"Solver total time    : {self.solver_total_time:.2f}s")
        self.logger.log(f"Total execution time : {total_duration:.2f}s")

    def _add_current_solution_as_hint(self) -> None:
        """Warm-starts the next stage from the previous stage's solution, instead of resolving
        cold."""
        self.model.clear_hints()
        for _, variable in self.x_cp.items():
            self.model.add_hint(variable, self.solver.value(variable))

    def _diagnose_infeasibility(self) -> list[str]:
        """
        Pinpoints which hard bound(s) (R3/R4/R5/R9/R10) made the model INFEASIBLE.

        Rebuilds a throwaway model with only the assignment (R1/R2) plus R3/R4/R5/R9/R10,
        each gated behind its own assumption literal forced true. CP-SAT's assumption-based
        core extraction then returns the minimal subset of those literals that can't all
        hold at once -- the actual conflicting bounds.
        """
        data: Data = self.data
        diag_model = CpModel()
        x: dict[tuple[Any, Any], IntVar] = {}

        for class_id in data.classes.index:
            for prof_id in data.profs.index:
                if data.W_cp.get((class_id, prof_id), 0) > 0:
                    x[class_id, prof_id] = diag_model.new_bool_var(f"x[{class_id},{prof_id}]")

        # (R1/R2) Same eligibility-restricted assignment as the main model.
        for class_id in data.classes.index:
            diag_model.add_exactly_one(
                x[class_id, prof_id] for prof_id in data.profs.index if (class_id, prof_id) in x
            )

        PDS1_id: int = data.disc_to_id["PDS1"]
        PDS2_id: int = data.disc_to_id["PDS2"]
        literals: list[IntVar] = []
        descriptions: dict[int, str] = {}

        def register(literal: IntVar, description: str) -> None:
            literals.append(literal)
            descriptions[literal.index] = description

        for prof_id in data.profs.index:
            prof_name: str = data.id_to_prof[prof_id]
            atl_expr = sum(
                data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                for class_id in data.classes.index if (class_id, prof_id) in x
            )

            r3_lit: IntVar = diag_model.new_bool_var(f"r3[{prof_id}]")
            diag_model.add(atl_expr >= data.ATL_min_p[prof_id]).only_enforce_if(r3_lit)
            register(
                r3_lit,
                f"[R3] Professor '{prof_name}': cannot reach the minimum annual load "
                f"(ATL_min={data.ATL_min_p[prof_id]})."
            )

            r4_lit: IntVar = diag_model.new_bool_var(f"r4[{prof_id}]")
            diag_model.add(
                atl_expr - data.ATL_min_p[prof_id] <= data.TO_max_p[prof_id]
            ).only_enforce_if(r4_lit)
            register(
                r4_lit,
                f"[R4] Professor '{prof_name}': cannot stay within the overload limit "
                f"(TO_max={data.TO_max_p[prof_id]})."
            )

            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                stl_1 = sum(
                    data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                    for class_id in data.classes.index
                    if data.s_c[class_id] == 1 and (class_id, prof_id) in x
                )
                stl_2 = sum(
                    data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                    for class_id in data.classes.index
                    if data.s_c[class_id] == 2 and (class_id, prof_id) in x
                )
                delta_ub = sum(data.H_d[d] for d in data.discs.index)
                delta: IntVar = diag_model.new_int_var(0, delta_ub, f"delta[{prof_id}]")
                diag_model.add_abs_equality(delta, stl_1 - stl_2)
                r5_lit: IntVar = diag_model.new_bool_var(f"r5[{prof_id}]")
                diag_model.add(delta <= data.DELTA_max_p[prof_id]).only_enforce_if(r5_lit)
                register(
                    r5_lit,
                    f"[R5] Professor '{prof_name}': cannot stay within the semester imbalance "
                    f"limit (DELTA_max={data.DELTA_max_p[prof_id]})."
                )

            for semester in data.semesters:
                pds_expr = sum(
                    x[class_id, prof_id] for class_id in data.classes.index
                    if data.s_c[class_id] == semester
                    and data.d_c[class_id] in (PDS1_id, PDS2_id) and (class_id, prof_id) in x
                )
                r9_lit: IntVar = diag_model.new_bool_var(f"r9[{prof_id},{semester}]")
                diag_model.add(pds_expr <= data.PDS_max_def).only_enforce_if(r9_lit)
                register(
                    r9_lit,
                    f"[R9] Professor '{prof_name}', semester {semester}: cannot stay within "
                    f"the PDS1/PDS2 cap ({data.PDS_max_def})."
                )

            for disc_id in data.discs.index:
                if disc_id in (PDS1_id, PDS2_id):
                    continue
                disc_expr = sum(
                    x[class_id, prof_id] for class_id in data.classes.index
                    if data.d_c[class_id] == disc_id and (class_id, prof_id) in x
                )
                r10_lit: IntVar = diag_model.new_bool_var(f"r10[{prof_id},{disc_id}]")
                diag_model.add(disc_expr <= data.DR_max_p[prof_id]).only_enforce_if(r10_lit)
                register(
                    r10_lit,
                    f"[R10] Professor '{prof_name}': cannot stay within the repeated-class cap "
                    f"for '{data.id_to_disc[disc_id]}' ({data.DR_max_p[prof_id]})."
                )

        diag_model.add_assumptions(literals)

        diag_solver = CpSolver()
        diag_solver.parameters.max_time_in_seconds = 10.0
        if diag_solver.solve(diag_model) != INFEASIBLE:
            # R1/R2 + R3-R10 alone are satisfiable, so the conflict lies in R6-R8's
            # fairness/fragmentation coupling, which this diagnostic omits.
            return []

        core = diag_solver.sufficient_assumptions_for_infeasibility()
        return sorted({descriptions[lit_index] for lit_index in core if lit_index in descriptions})

    def _build_variables(self) -> None:
        """
        Declares decision variables. Only (class, professor) pairs with W_cp > 0 get an
        x_cp variable -- ineligible/inactive/blocked pairs are left out of the model entirely
        (R2) rather than added and constrained to 0, keeping the model sparse.
        """
        data: Data = self.data
        model: CpModel = self.model
        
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
                if data.W_cp.get((class_id, prof_id), 0) > Constants.WEIGHT_ZERO:
                    self.x_cp[class_id, prof_id] = model.new_bool_var(
                        f"x_cp[{class_id}, {prof_id}]"
                    )

            for disc_id in data.discs.index:
                self.y_pd[prof_id, disc_id] = model.new_bool_var(f"y_pd[{prof_id}, {disc_id}]")

            for semester in data.semesters:
                class_ids: list[int] = classes_by_semester[semester]
                total_possible_STL: int = weighted_H(class_ids, prof_id)
                self.STL_ps[prof_id, semester] = model.new_int_var(
                    0, total_possible_STL, f"STL_ps[{prof_id}, {semester}]"
                )
                model.add(
                    self.STL_ps[prof_id, semester] == sum(
                        data.H_d[data.d_c[class_id]] * self.x_cp[class_id, prof_id]
                        for class_id in data.classes.index
                        if data.s_c[class_id] == semester and (class_id, prof_id) in self.x_cp
                    )
                )

            self.ATL_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"ATL_p[{prof_id}]")
            model.add(self.ATL_p[prof_id] == sum(self.STL_ps[prof_id, s] for s in data.semesters))

            self.TO_p[prof_id] = model.new_int_var(0, data.TO_max_p[prof_id], f"TO_p[{prof_id}]")
            model.add(self.TO_p[prof_id] == self.ATL_p[prof_id] - data.ATL_min_p[prof_id])

            self.DELTA_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"DELTA_p[{prof_id}]")
            model.add_abs_equality(
                self.DELTA_p[prof_id], self.STL_ps[prof_id, 1] - self.STL_ps[prof_id, 2]
            )

            self.N_p[prof_id] = model.new_int_var(0, len(data.discs), f"N_p[{prof_id}]")
            model.add(
                self.N_p[prof_id]
                == sum(self.y_pd[prof_id, disc_id] for disc_id in data.discs.index)
            )

            if data.ATL_min_p[prof_id] > 0:
                numerator_scaled: IntVar = model.new_int_var(
                    0, W_p_num_upper_bound_scaled, f"W_p_num[{prof_id}]"
                )
                denominator: IntVar = model.new_int_var(
                        1, len(self.data.classes), f"W_p_den[{prof_id}]" 
                        )
                model.add(
                    numerator_scaled == self.SCALE * sum(
                        data.W_cp[class_id, prof_id] * self.x_cp[class_id, prof_id]
                        for class_id in data.classes.index
                        if (class_id, prof_id) in self.x_cp
                    )
                )
                model.add(
                    denominator == sum(
                        self.x_cp[class_id, prof_id]
                        for class_id in data.classes.index
                        if (class_id, prof_id) in self.x_cp
                    )
                )
                self.W_p[prof_id] = model.new_int_var(0, W_p_upper_bound_scaled, f"W_p[{prof_id}]")
                model.add_division_equality(
                    self.W_p[prof_id], numerator_scaled, denominator
                )

        self.valid_profs = [
            prof_id for prof_id in data.profs.index
            if data.ATL_min_p[prof_id] > 0
            and not any(excl in data.id_to_prof[prof_id] for excl in self.EXCLUDED_PROF_TYPES)
        ]
        # Professors with a non-default DR_max_p have a custom repeated-class cap, so their
        # fragmentation is a deliberate outlier -- excluded from N_p aggregation (N_max/N_min,
        # objective 3/4) but still counted for satisfaction (W_p/W_max/W_min).
        self.frag_profs = [
            prof_id for prof_id in self.valid_profs
            if data.DR_max_p[prof_id] == data.DR_max_def
        ]

        self.W_max = model.new_int_var(0, W_p_upper_bound_scaled, "W_max")
        self.W_min = model.new_int_var(0, W_p_upper_bound_scaled, "W_min")
        model.add_max_equality(self.W_max, [self.W_p[prof_id] for prof_id in self.valid_profs])
        model.add_min_equality(self.W_min, [self.W_p[prof_id] for prof_id in self.valid_profs])

        self.N_max = model.new_int_var(0, len(data.discs), "N_max")
        self.N_min = model.new_int_var(0, len(data.discs), "N_min")
        model.add_max_equality(self.N_max, [self.N_p[prof_id] for prof_id in self.frag_profs])
        model.add_min_equality(self.N_min, [self.N_p[prof_id] for prof_id in self.frag_profs])

    def _build_constraints(self) -> None:
        """
        Wires the hard business rules (R1-R10, cross-referenced by the same tags in
        SolutionChecker) onto the variables declared in _build_variables(). R2 (eligibility)
        has no constraint here -- it's already enforced structurally, since x_cp only exists
        for pairs with W_cp > 0.
        """
        data: Data = self.data
        model: CpModel = self.model

        # (R1) Every class goes to exactly one professor.
        for class_id in data.classes.index:
            model.add_exactly_one([
                self.x_cp[class_id, prof_id]
                for prof_id in data.profs.index if (class_id, prof_id) in self.x_cp
            ])

        for prof_id in data.profs.index:
            # (R3) Minimum annual teaching load.
            model.add(self.ATL_p[prof_id] >= data.ATL_min_p[prof_id])
            # (R4) Maximum annual teaching overload.
            model.add(self.TO_p[prof_id] <= data.TO_max_p[prof_id])

            # (R5) Semester imbalance cap -- only meaningful for professors active in both
            # semesters.
            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                model.add(self.DELTA_p[prof_id] <= data.DELTA_max_p[prof_id])

            # (R6) y_pd tracks whether professor p teaches discipline d at all, feeding N_p
            # (fragmentation).
            for disc_id in data.discs.index:
                disc_classes = [
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.d_c[c_id] == disc_id and (c_id, prof_id) in self.x_cp
                ]
                if disc_classes:
                    model.add_max_equality(self.y_pd[prof_id, disc_id], disc_classes)
                else:
                    model.add(self.y_pd[prof_id, disc_id] == 0)

            if prof_id in self.valid_profs:
                # (R7) W_max/W_min bound the fairness spread used by objective 2.
                model.add(self.W_p[prof_id] <= self.W_max)
                model.add(self.W_p[prof_id] >= self.W_min)

            if prof_id in self.frag_profs:
                # (R8) N_max/N_min bound the fragmentation spread used by objective 4.
                model.add(self.N_p[prof_id] <= self.N_max)
                model.add(self.N_p[prof_id] >= self.N_min)

            PDS1_id: int = data.disc_to_id["PDS1"]
            PDS2_id: int = data.disc_to_id["PDS2"]

            # (R9) Cap on PDS1/PDS2 classes per professor per semester.
            for semester in data.semesters:
                PDS_classes = sum(
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.s_c[c_id] == semester and data.d_c[c_id] in (PDS1_id, PDS2_id)
                    and (c_id, prof_id) in self.x_cp
                )
                model.add(PDS_classes <= data.PDS_max_def)

            # (R10) Cap on repeated classes of the same (non-PDS) discipline per professor per
            # year.
            for disc_id in data.discs.index:
                if disc_id in (PDS1_id, PDS2_id):
                    continue
                disc_classes = [
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.d_c[c_id] == disc_id and (c_id, prof_id) in self.x_cp
                ]
                model.add(sum(disc_classes) <= data.DR_max_p[prof_id])
