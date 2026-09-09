"""CP-SAT formulation of the class assignment problem (R1-R9)."""
import math
import threading
import time
from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, NoReturn, cast

from ortools.sat.python.cp_model import (
    FEASIBLE,
    INFEASIBLE,
    OPTIMAL,
    UNKNOWN,
    Constraint,
    CpModel,
    CpSolver,
    CpSolverSolutionCallback,
    CpSolverStatus,
    IntVar,
    LinearExpr,
)

from src.config import SolveSettings
from src.data import Data
from src.data.constants import Constants
from src.model.control import NullControl, SolveControl, StagePlan, StageValues
from src.utils.exceptions import (
    DataValidationError,
    ModelInfeasibleError,
    ModelStateError,
    SolverTimeLimitError,
)
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


def format_objective(key: str, value: float) -> float | int:
    """Rounds an objective value for reporting.

    Args:
        key: Objective number, "1" to "4".
        value: The value already divided by its scale.

    Returns:
        An int for objectives 3 and 4, which count disciplines; the value
        rounded to 2 decimals otherwise.
    """
    return int(value) if key in ("3", "4") else round(value, 2)


def relative_gap(abs_gap: float | None, bound: float | None) -> float | None:
    """Reads the absolute gap as a share of the bound.

    The bound, not the stage value: the gap measures how much of what the bound
    still allows went undemonstrated.

    Args:
        abs_gap: Distance from the bound, in the objective's own units, or None
            where no bound has been proved.
        bound: The bound that was proved, in the same units.

    Returns:
        The gap as a percentage, or None where no bound was proved.
    """
    if abs_gap is None or bound is None:
        return None
    if bound == 0.0:
        # No denominator: any distance left over a zero bound is total
        return 0.0 if abs_gap == 0.0 else 100.0
    return round(abs(abs_gap) / abs(bound) * 100, 2)


def measure_stage(key: str, scale: int, raw_value: float, raw_bound: float) -> StageValues:
    """Scales one objective's value and bound, and measures the gap between.

    Args:
        key: Objective number, "1" to "4".
        scale: Divisor undoing SCALE for reporting.
        raw_value: The objective's value in the model's integer units.
        raw_bound: The bound in the same units. Infinite until one is proved.

    Returns:
        The four numbers the objective's row shows, gaps left None where no
        bound has been proved.
    """
    proven: bool = math.isfinite(raw_bound)
    bound: float | None = round(raw_bound / scale, 2) if proven else None
    abs_gap: float | None = round(abs(raw_value - raw_bound) / scale, 2) if proven else None
    return StageValues(
        stage_value=format_objective(key, raw_value / scale),
        bound=bound,
        abs_gap=abs_gap,
        rel_gap=relative_gap(abs_gap, bound),
    )


@dataclass(frozen=True)
class Stage:
    """One lexicographic objective, as the solve runs it.

    Attributes:
        key: Objective number, "1" to "4".
        label: Human name, e.g. "Global satisfaction".
        scale: Divisor undoing SCALE for reporting. 1 where the objective
            already counts whole disciplines.
        sense: "max" or "min".
        expr: Builds the objective's expression over the model's variables.
            Called again after the run to re-read the final value.
        budget: Seconds configured for this stage.
        bound: Posts this stage's result as a constraint on the stages after
            it, already relaxed. None on the last stage: nothing follows it.
    """

    key: str
    label: str
    scale: int
    sense: str
    expr: Callable[[], LinearExpr]
    budget: float
    bound: Callable[[LinearExpr, int], Constraint] | None


class _IncumbentCounter(CpSolverSolutionCallback):
    """Counts a stage's solutions, reporting each one to the control.

    Also reports the value and bound reached. CP-SAT exposes a bound mid-search
    only from inside a solution callback, so this is the one place the running
    ladder can read them.
    """

    def __init__(self, control: SolveControl, key: str, scale: int) -> None:
        super().__init__()
        self.count: int = 0
        self._control: SolveControl = control
        self._key: str = key
        self._scale: int = scale

    def on_solution_callback(self) -> None:
        # CP-SAT waits on this, so count and numbers go out in one report
        self.count += 1
        self._control.solution_found(
            self.count,
            measure_stage(
                self._key, self._scale, self.objective_value, self.best_objective_bound
            ),
        )


class TCCModel:
    """CP-SAT formulation of the class assignment problem.

    Solves the 4 objectives lexicographically:

      1. max sum(W_p)  global satisfaction
      2. max W_min     satisfaction balance
      3. min sum(N_p)  global fragmentation
      4. min N_max     fragmentation balance

    Each stage fixes its own stage value as a constraint on the stages after
    it, relaxed by its relaxation factor, so a lower-priority objective cannot
    undo a higher-priority one.

    Attributes:
        data: The validated instance the model is built over.
        solved_successfully: False until every stage has finished.
        final_status: OPTIMAL only when all four stages proved optimality.
        stage_statuses: CP-SAT status per objective, keyed "1".."4".
        metrics: Times, statuses and objective values, keyed for the reporter.
        x_cp, y_pd, STL_ps, ATL_p, TO_p, DELTA_p, N_p, y_p_PDS, W_p: Decision
            variables of equations (3)-(16), keyed by id. Empty until build().
        P_sat: Professors the satisfaction objectives range over.
        P_frag: Professors the fragmentation objectives range over.
    """

    # Not permanent staff, so the fairness objectives leave them out. Only
    # substitutes need it: a volunteer or external has no minimum load anyway
    EXCLUDED_PROF_TYPES: list[str] = ["SUBST", "VOLUNT", "EXTERNO"]
    # CP-SAT is integer-only; W_p is a ratio, scaled to keep 2 decimals
    SCALE: int = 100
    # Short enough that a click lands as one, cheap enough to keep up all run
    CONTROL_POLL_SECONDS: float = 0.25
    # The formulation fixes the four objectives, so a SolveSettings that
    # describes any other number cannot be run
    STAGE_COUNT: int = 4
    # A blank time-budget cell would read as a missing measurement
    NO_LIMIT_LABEL: str = "No limit"

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self.data: Data = data
        self.logger: ExecutionLogger = logger
        self.model: CpModel = CpModel()
        self.solver: CpSolver = CpSolver()

        self.start_time: float = 0.0
        self.solver_total_time: float = 0.0
        self.solved_successfully: bool = False
        self.final_status: str = "Model has not been solved yet."
        # Keyed "1".."4". A FEASIBLE stage means that objective was never
        # proved optimal, and final_status has to keep reporting it
        self.stage_statuses: dict[str, str] = {}
        self.metrics: dict[str, Any] = {}

        # Populated by build()
        self.x_cp: dict[tuple[Any, Any], IntVar] = {}
        self.y_pd: dict[tuple[Any, Any], IntVar] = {}
        self.STL_ps: dict[tuple[Any, Any], IntVar] = {}
        self.ATL_p: dict[Any, IntVar] = {}
        self.TO_p: dict[Any, IntVar] = {}
        self.DELTA_p: dict[Any, IntVar] = {}
        self.N_p: dict[Any, IntVar] = {}
        self.y_p_PDS: dict[Any, IntVar] = {}
        self.W_p: dict[Any, IntVar] = {}
        self.P_sat: list[Any] = []
        self.P_frag: list[Any] = []
        self.W_min: IntVar = cast(IntVar, None)
        self.N_max: IntVar = cast(IntVar, None)

    def build(self) -> None:
        """Declares the variables and posts constraints R1-R9.

        Must run before solve().
        """
        self._build_variables()
        self._build_constraints()

    def _run_stage(
        self, control: SolveControl, stage: Stage
    ) -> tuple[CpSolverStatus | None, int, str | None]:
        """Solves the current objective while watching for a command.

        The solve runs in its own thread so the caller can stop it. CP-SAT only
        calls back on an improved solution, so a stage that finds nothing would
        otherwise ignore an abort for as long as it runs. stop_search() is
        re-issued every poll because it is a no-op until CpSolver.solve() has
        built the wrapper it talks to, and a command landing in that gap would
        be lost.

        A command already pending when the stage starts is honoured without
        searching at all: between two stages there is no watchdog running, and
        a click landing there would otherwise be dropped.

        Args:
            control: Where progress goes and commands come from.
            stage: The objective being solved, whose key and scale the live
                value and bound are reported under.

        Returns:
            The CP-SAT status, how many solutions the stage found, and the
            command that cut it short, if any. The status is None when a
            pending command stopped the stage from running.
        """
        pending: str | None = control.command()
        if pending is not None:
            return None, 0, pending

        counter: _IncumbentCounter = _IncumbentCounter(control, stage.key, stage.scale)
        outcome: dict[str, CpSolverStatus] = {}
        failure: list[BaseException] = []

        def run() -> None:
            try:
                outcome["status"] = self.solver.solve(self.model, counter)
            except BaseException as exc:
                failure.append(exc)

        worker: threading.Thread = threading.Thread(target=run, daemon=True)
        worker.start()

        command: str | None = None
        while worker.is_alive():
            worker.join(self.CONTROL_POLL_SECONDS)
            if command is None:
                command = control.command()
            if command is not None:
                self.solver.stop_search()
            else:
                control.heartbeat(time.perf_counter() - self.start_time)

        if failure:
            raise failure[0]

        return outcome["status"], counter.count, command

    def _build_stages(self, settings: SolveSettings) -> list[Stage]:
        """Pairs the four objectives with one run's budgets and relaxations.

        Args:
            settings: Per-stage controls, in run order.

        Returns:
            The stages in lexicographic order.
        """
        model: CpModel = self.model
        relax_obj1: float = settings.stages[0].relaxation
        relax_obj2: float = settings.stages[1].relaxation
        # Objective 3 counts disciplines, so its slack has to land on an integer
        relax_obj3: int = int(settings.stages[2].relaxation)

        return [
            Stage(  # (29) max sum(W_p)
                key="1", label="Global satisfaction", sense="max", scale=self.SCALE,
                budget=settings.stages[0].budget,
                expr=lambda: LinearExpr.sum(
                    [self.W_p[prof_id] for prof_id in self.P_sat]
                ),
                bound=lambda expr, val: model.add(expr >= int(val * relax_obj1)),
            ),
            Stage(  # (30) max W_min
                key="2", label="Satisfaction balance", sense="max", scale=self.SCALE,
                budget=settings.stages[1].budget,
                expr=lambda: self.W_min,
                bound=lambda expr, val: model.add(expr >= int(val * relax_obj2)),
            ),
            Stage(  # (31) min sum(N_p)
                key="3", label="Global fragmentation", sense="min", scale=1,
                budget=settings.stages[2].budget,
                expr=lambda: LinearExpr.sum(
                    [self.N_p[prof_id] for prof_id in self.P_frag]
                ),
                bound=lambda expr, val: model.add(expr <= val + relax_obj3),
            ),
            Stage(  # (32) min N_max
                key="4", label="Fragmentation balance", sense="min", scale=1,
                budget=settings.stages[3].budget,
                expr=lambda: self.N_max,
                bound=None,
            ),
        ]

    @staticmethod
    def _stage_time_budget(remaining_budgets: Sequence[float], time_left: float) -> float:
        """Splits the time left over the stages still to run.

        A stage that ends early leaves time behind, so the share is worked out
        again at every stage rather than fixed before the run.

        Args:
            remaining_budgets: Configured budgets of the stage about to run and
                of the ones after it, that stage first.
            time_left: Seconds left in the whole run.

        Returns:
            Seconds for the stage about to run, never below 1: CP-SAT returns
            UNKNOWN immediately on a zero budget.
        """
        total_remaining: float = sum(remaining_budgets)
        if total_remaining <= 0:
            return 1.0
        return max(1.0, time_left * remaining_budgets[0] / total_remaining)

    def _mark_remaining_skipped(self, stages: Sequence[Stage], from_index: int) -> None:
        """Records every stage from `from_index` on as SKIPPED."""
        for later in stages[from_index:]:
            self.stage_statuses[later.key] = "SKIPPED"
            self.metrics[f"status_obj_{later.key}"] = "SKIPPED"

    def _raise_for_stage_status(
        self, stage: Stage, status: CpSolverStatus, command: str | None, stage_time: float
    ) -> NoReturn:
        """Raises for a stage that ended with no solution to hand on.

        Args:
            stage: The stage that ended.
            status: Its CP-SAT status, known to be neither OPTIMAL nor FEASIBLE.
            command: The command that cut it short, if any. A stopped search
                reports UNKNOWN, which is not the timeout it would otherwise
                be read as.
            stage_time: Seconds the stage was given, for the timeout message,
                or infinity on a run with no time limit.

        Raises:
            ModelStateError: The run was aborted, the search stopped with no
                solution on a run that had no time limit, or the status is one
                nothing else accounts for.
            SolverTimeLimitError: The stage was skipped, or ran out of time.
            ModelInfeasibleError: The stage proved the model infeasible.
                Carries the bounds behind the conflict as problems.
        """
        if command == "ABORT":
            msg = f"Run aborted during stage {stage.key} before any solution was found."
            self.logger.log(msg, level="ERROR")
            raise ModelStateError(msg)

        if command == "SKIP":
            msg = f"Stage {stage.key} was skipped before any solution was found."
            self.logger.log(msg, level="ERROR")
            raise SolverTimeLimitError(msg)

        if status == INFEASIBLE:
            violations: list[Problem] = self._diagnose_infeasibility()
            msg = f"Stage {stage.key} failed: Model is INFEASIBLE."
            # The bounds ride along as problems; the log has no structure
            # for them
            self.logger.log(
                msg + "".join(f"\n  - {v.message}" for v in violations), level="ERROR"
            )
            raise ModelInfeasibleError(msg, problems=violations)

        if status == UNKNOWN:
            # The 408 tells the user to raise a budget that is not in force
            if math.isinf(stage_time):
                msg = f"Stage {stage.key} failed: Solver stopped before finding a solution."
                self.logger.log(msg, level="ERROR")
                raise ModelStateError(msg)

            msg = f"Stage {stage.key} failed: Solver timed out after {stage_time:.2f}s."
            self.logger.log(msg, level="ERROR")
            raise SolverTimeLimitError(msg)

        raise ModelStateError(
            f"Stage {stage.key} terminated with status: {self.solver.status_name(status)}."
        )

    def solve(self, settings: SolveSettings, control: SolveControl | None = None) -> None:
        """Runs the 4 objectives in priority order, each on its own budget.

        Each stage's value becomes a constraint on the stages after it,
        relaxed by its relaxation factor: a strict lock often leaves the
        lower-priority objectives no room at all, so the caller trades a little
        satisfaction for balance.

        Args:
            settings: Budget and relaxation factor per stage, plus the debug
                and no-time-limit flags. Must carry exactly STAGE_COUNT stages.
                With no time limit the budgets are ignored and every stage runs
                until it proves optimality.
            control: Progress sink and command source. Defaults to a control
                that discards everything, which is what the CLI uses.

        Raises:
            ModelStateError: `settings` does not describe every stage, a stage
                was aborted before it solved anything, or one ended in a status
                nothing else accounts for.
            ModelInfeasibleError: A stage proved the model infeasible. Carries
                the bounds behind the conflict as problems.
            SolverTimeLimitError: A stage ran out of time with no solution.
        """
        model: CpModel = self.model
        solver: CpSolver = self.solver
        control = control or NullControl()

        if len(settings.stages) != self.STAGE_COUNT:
            raise ModelStateError(
                f"The solve needs settings for {self.STAGE_COUNT} stages, "
                f"but {len(settings.stages)} were given."
            )

        total_max_time: float = settings.total_budget

        self.start_time = time.perf_counter()
        aborted: bool = False
        self.solver_total_time = 0.0
        self.solved_successfully = False
        self.final_status = "Model has not been solved yet."
        self.stage_statuses = {}
        # The units the results tables print: a percentage given up for the two
        # that maximize, absolute slack in disciplines for the one that does not
        self.metrics = {
            "relax_obj1": round((1 - settings.stages[0].relaxation) * 100, 2),
            "relax_obj2": round((1 - settings.stages[1].relaxation) * 100, 2),
            "relax_obj3": int(settings.stages[2].relaxation),
        }

        self.logger.header("Initializing Optimization Solver")
        self.logger.log(
            "Total solver time: no limit" if settings.no_time_limit
            else f"Total solver time set to: {total_max_time:.2f}s"
        )
        solver.parameters.log_search_progress = settings.debug

        stages: list[Stage] = self._build_stages(settings)

        control.run_started(
            total_max_time,
            [StagePlan(key=stage.key, label=stage.label) for stage in stages],
        )

        for stage_index, stage in enumerate(stages):
            expression: LinearExpr = stage.expr()
            if stage.sense == "max":
                model.maximize(expression)
            else:
                model.minimize(expression)

            stage_time: float
            if settings.no_time_limit:
                stage_time = math.inf
            else:
                time_left: float = total_max_time - (time.perf_counter() - self.start_time)
                stage_time = self._stage_time_budget(
                    [later.budget for later in stages[stage_index:]], time_left
                )
            solver.parameters.max_time_in_seconds = stage_time

            self.metrics[f"max_time_obj_{stage.key}"] = (
                self.NO_LIMIT_LABEL if settings.no_time_limit else round(stage_time, 2)
            )
            self.logger.log(
                f"Solving stage {stage.key}/{len(stages)}: {stage.label} "
                + ("(no time limit)" if settings.no_time_limit
                   else f"({stage_time:.2f}s allocated)")
            )

            control.stage_started(stage_index, stage.key)

            stage_start_time: float = time.perf_counter()
            status: CpSolverStatus | None
            command: str | None
            # The solution count reaches the control through the callback
            status, _solutions, command = self._run_stage(control, stage)

            if status is None:
                if stage_index == 0:
                    # Nothing is solved yet, so there is no solution to keep
                    msg = (
                        f"Run {'aborted' if command == 'ABORT' else 'skipped'} before "
                        f"any solution was found."
                    )
                    self.logger.log(msg, level="ERROR")
                    if command == "ABORT":
                        raise ModelStateError(msg)
                    raise SolverTimeLimitError(msg)

                self.stage_statuses[stage.key] = "SKIPPED"
                self.metrics[f"status_obj_{stage.key}"] = "SKIPPED"
                control.stage_finished(
                    stage.key, "SKIPPED", time.perf_counter() - self.start_time
                )

                if command == "SKIP":
                    self.logger.log(
                        f"Stage {stage.key} skipped before it started.", level="WARN"
                    )
                    continue

                self._mark_remaining_skipped(stages, stage_index + 1)
                self.logger.log(
                    f"Run aborted before stage {stage.key} started.", level="WARN"
                )
                aborted = True
                break

            self.metrics[f"time_obj_{stage.key}"] = round(
                time.perf_counter() - stage_start_time, 2
            )
            self.solver_total_time += solver.wall_time
            stage_status: str = solver.status_name(status)
            self.stage_statuses[stage.key] = stage_status
            self.metrics[f"status_obj_{stage.key}"] = stage_status
            control.stage_finished(
                stage.key, stage_status, time.perf_counter() - self.start_time
            )

            if status not in (OPTIMAL, FEASIBLE):
                self._raise_for_stage_status(stage, status, command, stage_time)

            stage_value: int = solver.value(expression)
            result: float = stage_value / stage.scale

            # The bound can tighten after the last solution the callback saw
            values: StageValues = measure_stage(
                stage.key, stage.scale, stage_value, solver.best_objective_bound
            )
            control.stage_values(stage.key, values)

            self.metrics[f"stage_result_obj_{stage.key}"] = values.stage_value
            self.metrics[f"bound_obj_{stage.key}"] = values.bound
            self.metrics[f"abs_gap_obj_{stage.key}"] = values.abs_gap
            self.metrics[f"gap_obj_{stage.key}"] = values.rel_gap

            abs_gap: float | None = values.abs_gap
            self.logger.log(
                f"Stage {stage.key} optimized successfully. Value recorded: {result:.2f} "
                f"({'no bound proven' if abs_gap is None else f'{abs_gap:.2f} from the bound'})"
            )

            if command == "ABORT":
                self._mark_remaining_skipped(stages, stage_index + 1)
                self.logger.log(
                    f"Run aborted after stage {stage.key}: "
                    f"{len(stages) - stage_index - 1} objective(s) skipped.",
                    level="WARN",
                )
                aborted = True
                break

            if stage.bound is not None:
                stage.bound(expression, stage_value)

            self._add_current_solution_as_hint()

        self.solved_successfully = True

        # Later stages may move an objective anywhere its relaxation allows, so
        # the final values are re-read from the solution instead of taken from
        # the stage records
        for stage in stages:
            final_value: float = solver.value(stage.expr()) / stage.scale
            self.metrics[f"result_obj_{stage.key}"] = format_objective(
                stage.key, final_value
            )

        # One FEASIBLE stage means part of the lexicographic order was decided
        # under a time limit, so the whole run is only FEASIBLE. An aborted run
        # holds a real solution; it is the order that is incomplete
        self.final_status = (
            "ABORTED" if aborted
            else solver.status_name(OPTIMAL)
            if all(s == solver.status_name(OPTIMAL) for s in self.stage_statuses.values())
            else solver.status_name(FEASIBLE)
        )
        self.metrics["final_status"] = self.final_status

        total_duration: float = time.perf_counter() - self.start_time
        self.metrics["total_execution_time"] = round(total_duration, 2)
        self.metrics["solver_total_time"] = round(self.solver_total_time, 2)

        self.logger.header("Final Statistics")
        self.logger.log(f"Status (overall)     : {self.final_status}")
        for stage in stages:
            self.logger.log(
                f"Objective {stage.key} ({stage.label}): "
                f"status={self.stage_statuses.get(stage.key, 'SKIPPED')}, "
                f"stage value={self.metrics.get(f'stage_result_obj_{stage.key}', 'n/a')}, "
                f"bound={self.metrics.get(f'bound_obj_{stage.key}', 'n/a')}, "
                f"final={self.metrics.get(f'result_obj_{stage.key}', 'n/a')}, "
                f"gap={self.metrics.get(f'abs_gap_obj_{stage.key}', 'n/a')} "
                f"({self.metrics.get(f'gap_obj_{stage.key}', 'n/a')}%)"
            )
        self.logger.log(f"Solver total time    : {self.solver_total_time:.2f}s")
        self.logger.log(f"Total execution time : {total_duration:.2f}s")

    def _add_current_solution_as_hint(self) -> None:
        """Warm-starts the next stage with the current assignment.

        Without a hint the next stage restarts the search cold.
        """
        self.model.clear_hints()
        for _, variable in self.x_cp.items():
            self.model.add_hint(variable, self.solver.value(variable))

    def _diagnose_infeasibility(self) -> list[Problem]:
        """Names the per-professor bounds that make the model INFEASIBLE.

        CP-SAT reports only "INFEASIBLE", never the guilty constraint. A
        throwaway model with R1/R2 plus one assumption literal per bound gives
        an unsat core over those literals.

        Returns:
            One problem per bound in the core (R3, R4, R5, R8 or R9), each
            targeting a professor's row. Empty when the conflict cannot be
            reproduced here or the 10s diagnostic budget ran out.
        """
        data: Data = self.data
        diag_model = CpModel()
        x: dict[tuple[Any, Any], IntVar] = {}

        for class_id in data.classes.index:
            for prof_id in data.profs.index:
                if data.W_cp.get((class_id, prof_id), 0) > 0:
                    x[class_id, prof_id] = diag_model.new_bool_var(f"x[{class_id},{prof_id}]")

        # (R1/R2) Same assignment core as the main model
        for class_id in data.classes.index:
            diag_model.add_exactly_one(
                x[class_id, prof_id] for prof_id in data.profs.index if (class_id, prof_id) in x
            )

        PDS_ids: frozenset[int] = data.PDS_disc_ids
        literals: list[IntVar] = []
        findings: dict[int, Problem] = {}

        def register(literal: IntVar, code: Code, problem: str, prof_id: int) -> None:
            literals.append(literal)
            findings[literal.index] = Problem(
                code=code, problem=problem, targets=(data.prof_target(prof_id),)
            )

        for prof_id in data.profs.index:
            prof_name: str = data.id_to_prof[prof_id]
            atl_expr = sum(
                data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                for class_id in data.classes.index if (class_id, prof_id) in x
            )

            r3_lit: IntVar = diag_model.new_bool_var(f"r3[{prof_id}]")
            diag_model.add(atl_expr >= data.ATL_min_p[prof_id]).only_enforce_if(r3_lit)
            register(
                r3_lit, Code.R3,
                f"Professor '{prof_name}': cannot reach the minimum annual load "
                f"(ATL_min={data.ATL_min_p[prof_id]}).",
                prof_id
            )

            r4_lit: IntVar = diag_model.new_bool_var(f"r4[{prof_id}]")
            diag_model.add(
                atl_expr - data.ATL_min_p[prof_id] <= data.TO_max_p[prof_id]
            ).only_enforce_if(r4_lit)
            register(
                r4_lit, Code.R4,
                f"Professor '{prof_name}': cannot stay within the overload limit "
                f"(TO_max={data.TO_max_p[prof_id]}).",
                prof_id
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
                    r5_lit, Code.R5,
                    f"Professor '{prof_name}': cannot stay within the semester imbalance "
                    f"limit (DELTA_max={data.DELTA_max_p[prof_id]}).",
                    prof_id
                )

            for semester in data.semesters:
                pds_expr = sum(
                    x[class_id, prof_id] for class_id in data.classes.index
                    if data.s_c[class_id] == semester
                    and data.d_c[class_id] in PDS_ids and (class_id, prof_id) in x
                )
                r8_lit: IntVar = diag_model.new_bool_var(f"r8[{prof_id},{semester}]")
                diag_model.add(pds_expr <= data.PDS_max_def).only_enforce_if(r8_lit)
                register(
                    r8_lit, Code.R8,
                    f"Professor '{prof_name}', semester {semester}: cannot stay within the "
                    f"{'/'.join(Constants.PDS_DISC_ALIASES)} cap ({data.PDS_max_def}).",
                    prof_id
                )

            for disc_id in data.discs.index:
                if disc_id in PDS_ids:
                    continue
                disc_expr = sum(
                    x[class_id, prof_id] for class_id in data.classes.index
                    if data.d_c[class_id] == disc_id and (class_id, prof_id) in x
                )
                r9_lit: IntVar = diag_model.new_bool_var(f"r9[{prof_id},{disc_id}]")
                diag_model.add(disc_expr <= data.DR_max_p[prof_id]).only_enforce_if(r9_lit)
                register(
                    r9_lit, Code.R9,
                    f"Professor '{prof_name}': cannot stay within the repeated-class cap for "
                    f"'{data.id_to_disc[disc_id]}' ({data.DR_max_p[prof_id]}).",
                    prof_id
                )

        diag_model.add_assumptions(literals)

        diag_solver = CpSolver()
        diag_solver.parameters.max_time_in_seconds = 10.0
        if diag_solver.solve(diag_model) != INFEASIBLE:
            # Either the conflict is in something not reproduced here (a
            # relaxation constraint from an earlier stage, say), or 10s ran out.
            # Blaming the wrong rule is worse
            return []

        core = diag_solver.sufficient_assumptions_for_infeasibility()
        return [findings[lit_index] for lit_index in sorted(core) if lit_index in findings]

    def _build_variables(self) -> None:
        """Declares x_cp, y_pd and the derived variables of equations (3)-(16).

        R2 is enforced structurally: x_cp exists only where W_cp > 0, so
        ineligible, inactive or blocked pairs are absent from the model rather
        than fixed to 0.

        Raises:
            DataValidationError: No professor takes part in the objectives, so
                stages 1 and 2 would optimize nothing.
        """
        data: Data = self.data
        model: CpModel = self.model

        PDS_ids: frozenset[int] = data.PDS_disc_ids
        # N_p counts all PDS disciplines as one, so the ceiling drops by the
        # extra ones
        N_p_upper_bound: int = len(data.discs) - max(0, len(PDS_ids) - 1)

        # W_p divides by the class count, so it needs a professor sure to take
        # a class: a minimum load forces one by R3, a preassignment by R1
        P_car: frozenset[int] = frozenset(
            prof_id for prof_id in data.profs.index if data.ATL_min_p[prof_id] > 0
        ) | frozenset(data.preassigned.values())

        self.P_sat = [
            prof_id for prof_id in data.profs.index
            if prof_id in P_car
            and not any(excl in data.id_to_prof[prof_id] for excl in self.EXCLUDED_PROF_TYPES)
        ]
        # Objectives 1 and 2 range over this list, so an empty one optimizes
        # nothing
        if not self.P_sat:
            raise DataValidationError([Problem(
                code=Code.S9,
                problem=(
                    "No professor takes part in the objectives: each one either is guaranteed "
                    "no class at all, having neither a minimum annual teaching load nor a "
                    "preassigned class, or is one of the types left out of the fairness "
                    f"objectives ({', '.join(self.EXCLUDED_PROF_TYPES)})."
                ),
                fix="Set a minimum semester load for at least one ordinary professor.",
                targets=(ErrorTarget(sheet=Sheet.PROFESSORS),),
            )])

        # W_p is an average of W_cp, so it never exceeds a single weight
        W_p_upper_bound_scaled: int = Constants.WEIGHT_MAX * self.SCALE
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

            for semester in data.semesters:
                class_ids: list[int] = classes_by_semester[semester]
                total_possible_STL: int = weighted_H(class_ids, prof_id)
                self.STL_ps[prof_id, semester] = model.new_int_var(
                    0, total_possible_STL, f"STL_ps[{prof_id}, {semester}]"
                )
                semester_classes: list[int] = [
                    class_id for class_id in class_ids if (class_id, prof_id) in self.x_cp
                ]
                model.add(
                    self.STL_ps[prof_id, semester] == LinearExpr.weighted_sum(
                        [self.x_cp[class_id, prof_id] for class_id in semester_classes],
                        [data.H_d[data.d_c[class_id]] for class_id in semester_classes],
                    )
                )

            self.ATL_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"ATL_p[{prof_id}]")
            model.add(
                self.ATL_p[prof_id]
                == LinearExpr.sum([self.STL_ps[prof_id, s] for s in data.semesters])
            )

            # (7)/(8) The [0, TO_max_p] domain already encodes R3 and R4; the
            # explicit constraints in _build_constraints() restate them for
            # readability
            self.TO_p[prof_id] = model.new_int_var(0, data.TO_max_p[prof_id], f"TO_p[{prof_id}]")
            model.add(self.TO_p[prof_id] == self.ATL_p[prof_id] - data.ATL_min_p[prof_id])

            self.DELTA_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"DELTA_p[{prof_id}]")
            model.add_abs_equality(
                self.DELTA_p[prof_id], self.STL_ps[prof_id, 1] - self.STL_ps[prof_id, 2]
            )

            # (13)/(14) Distinct disciplines assigned to p. A professor active
            # in no semester takes no class, so there is nothing to count
            if any(data.A_ps[prof_id, semester] for semester in data.semesters):
                # y_pd = 1 exactly when p teaches at least one class of d
                for disc_id in data.discs.index:
                    self.y_pd[prof_id, disc_id] = model.new_bool_var(
                        f"y_pd[{prof_id}, {disc_id}]"
                    )
                    disc_classes: list[IntVar] = [
                        self.x_cp[class_id, prof_id] for class_id in data.classes.index
                        if data.d_c[class_id] == disc_id and (class_id, prof_id) in self.x_cp
                    ]
                    if disc_classes:
                        model.add_max_equality(self.y_pd[prof_id, disc_id], disc_classes)
                    else:
                        model.add(self.y_pd[prof_id, disc_id] == 0)

                # All PDS disciplines share one indicator, so together they add
                # at most 1
                self.y_p_PDS[prof_id] = model.new_bool_var(f"y_p_PDS[{prof_id}]")
                if PDS_ids:
                    model.add_max_equality(
                        self.y_p_PDS[prof_id],
                        [self.y_pd[prof_id, disc_id] for disc_id in PDS_ids]
                    )
                else:
                    model.add(self.y_p_PDS[prof_id] == 0)

                self.N_p[prof_id] = model.new_int_var(0, N_p_upper_bound, f"N_p[{prof_id}]")
                model.add(
                    self.N_p[prof_id]
                    == LinearExpr.sum(
                        [
                            self.y_pd[prof_id, disc_id] for disc_id in data.discs.index
                            if disc_id not in PDS_ids
                        ]
                        + [self.y_p_PDS[prof_id]]
                    )
                )

            # W_p = sum(W_cp * x_cp) / sum(x_cp), scaled to survive integer
            # division. Outside P_car the denominator can be 0
            if prof_id in P_car:
                # R3/R4 cap p's load at ATL_min + TO_max, and the shortest class
                # they may teach fills the least of it, so nothing fits more
                eligible_classes: list[int] = [
                    class_id for class_id in data.classes.index
                    if (class_id, prof_id) in self.x_cp
                ]
                eligible_H: list[int] = [
                    data.H_d[data.d_c[class_id]] for class_id in eligible_classes
                ]
                # P_car always has an eligible class: V4 where ATL_min_p > 0,
                # V3 for a preassignment. The floor hits 0 only where R3 and R4
                # conflict, and an empty domain would hide that
                max_classes: int = max(1, min(
                    len(eligible_H),
                    (data.ATL_min_p[prof_id] + data.TO_max_p[prof_id]) // min(eligible_H),
                ))

                numerator_scaled: IntVar = model.new_int_var(
                    0, Constants.WEIGHT_MAX * max_classes * self.SCALE, f"W_p_num[{prof_id}]"
                )
                # add_division_equality rejects a domain containing 0, hence
                # the lower bound of 1. Safe: P_car already has a class forced
                denominator: IntVar = model.new_int_var(
                    1, max_classes, f"W_p_den[{prof_id}]"
                )
                eligible_x: list[IntVar] = [
                    self.x_cp[class_id, prof_id] for class_id in eligible_classes
                ]
                model.add(
                    numerator_scaled == LinearExpr.weighted_sum(
                        eligible_x,
                        [
                            self.SCALE * data.W_cp[class_id, prof_id]
                            for class_id in eligible_classes
                        ],
                    )
                )
                model.add(denominator == LinearExpr.sum(eligible_x))
                self.W_p[prof_id] = model.new_int_var(0, W_p_upper_bound_scaled, f"W_p[{prof_id}]")
                model.add_division_equality(
                    self.W_p[prof_id], numerator_scaled, denominator
                )

        # A non-default DR_max_p widened the cap on purpose, so that professor
        # is an intended outlier: out of objectives 3 and 4, still in 1 and 2
        self.P_frag = [
            prof_id for prof_id in self.P_sat
            if data.DR_max_p[prof_id] == data.DR_max_def
        ]
        # N_max is the maximum of this list, and CP-SAT reads a maximum over an
        # empty one as infeasible, failing objective 1 for a reason lying in 3
        if not self.P_frag:
            raise DataValidationError([Problem(
                code=Code.S9,
                problem=(
                    "No professor takes part in the fragmentation objectives: every professor "
                    "the satisfaction objectives cover was granted a maximum annual discipline "
                    f"repetition of their own, different from the default of "
                    f"{data.DR_max_def}, which leaves them out as intended outliers."
                ),
                fix=(
                    "Clear the annual repetition cell of at least one ordinary professor, so "
                    f"they take the default of {data.DR_max_def}."
                ),
                targets=(ErrorTarget(sheet=Sheet.PROFESSORS),),
            )])

        # (15)/(16) The extremes objectives 2 and 4 act on. Equalities rather
        # than the inequalities of R6/R7, so both stay pinned in the stages that
        # optimize neither
        self.W_min = model.new_int_var(0, W_p_upper_bound_scaled, "W_min")
        model.add_min_equality(self.W_min, [self.W_p[prof_id] for prof_id in self.P_sat])

        self.N_max = model.new_int_var(0, N_p_upper_bound, "N_max")
        model.add_max_equality(self.N_max, [self.N_p[prof_id] for prof_id in self.P_frag])

    def _build_constraints(self) -> None:
        """Posts hard rules R1-R9 on the variables from _build_variables().

        The same R-tags label the equivalent checks in SolutionChecker. R2 is
        absent on purpose: it holds by construction of x_cp.
        """
        data: Data = self.data
        model: CpModel = self.model

        PDS_ids: frozenset[int] = data.PDS_disc_ids

        # (R1) Every class goes to exactly one professor
        for class_id in data.classes.index:
            model.add_exactly_one([
                self.x_cp[class_id, prof_id]
                for prof_id in data.profs.index if (class_id, prof_id) in self.x_cp
            ])

        for prof_id in data.profs.index:
            # (R3) Minimum annual teaching load
            model.add(self.ATL_p[prof_id] >= data.ATL_min_p[prof_id])
            # (R4) Maximum annual teaching overload
            model.add(self.TO_p[prof_id] <= data.TO_max_p[prof_id])

            # (R5) Imbalance cap. Skipped for a one-semester professor, whose
            # whole load sits on one side and makes DELTA_p trivially large
            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                model.add(self.DELTA_p[prof_id] <= data.DELTA_max_p[prof_id])

            if prof_id in self.P_sat:
                # (R6) Floor on satisfaction, raised by objective 2
                model.add(self.W_p[prof_id] >= self.W_min)

            if prof_id in self.P_frag:
                # (R7) Ceiling on fragmentation, lowered by objective 4
                model.add(self.N_p[prof_id] <= self.N_max)

            # (R8) Cap on PDS classes per professor per semester
            for semester in data.semesters:
                PDS_classes = [
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.s_c[c_id] == semester and data.d_c[c_id] in PDS_ids
                    and (c_id, prof_id) in self.x_cp
                ]
                model.add(LinearExpr.sum(PDS_classes) <= data.PDS_max_def)

            # (R9) Cap on classes of the same discipline per year. PDS
            # disciplines are excluded: R8 already caps them, per semester
            for disc_id in data.discs.index:
                if disc_id in PDS_ids:
                    continue
                disc_classes = [
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.d_c[c_id] == disc_id and (c_id, prof_id) in self.x_cp
                ]
                model.add(LinearExpr.sum(disc_classes) <= data.DR_max_p[prof_id])
