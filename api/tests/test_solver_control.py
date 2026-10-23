"""Tests for the control a running solve reports to and takes orders from

The model runs each objective in a worker thread so a command can stop it
mid-search. These tests drive that loop with scripted controls instead of a
real Redis, which is also the only way to make "skip" deterministic.
"""
import threading
import time
from typing import Any

import pytest

from src.config import build_solve_settings
from src.model import PDTFModel, SolutionReporter
from src.model.control import SolveControl, StagePlan, StageValues
from src.utils.exceptions import ModelStateError, SolverTimeLimitError
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, preference, professor


def build_model() -> PDTFModel:
    """A four-professor instance, solved in well under a second"""
    profs = [professor(alias, min_load=(4, 4)) for alias in ("A", "B", "C", "D")]
    discs = [discipline(alias, hours=4) for alias in ("DA", "DB", "DC", "DD")]
    classes = [
        klass(disc, semester=semester, number=1)
        for disc in ("DA", "DB", "DC", "DD")
        for semester in (1, 2)
    ]
    prefs = [
        preference(prof, disc, semester=semester, value=value)
        for prof, disc, value in (
            ("A", "DA", 5), ("B", "DB", 5), ("C", "DC", 5), ("D", "DD", 5),
            ("A", "DB", 3), ("B", "DC", 3), ("C", "DD", 3), ("D", "DA", 3),
        )
        for semester in (1, 2)
    ]
    data = make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        prefs=prefs,
        eligibility={alias: ["DA", "DB", "DC", "DD"] for alias in ("A", "B", "C", "D")},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    return model


class RecordingControl:
    """Records every callback and never issues a command."""

    def __init__(self) -> None:
        self.events: list[tuple[str, Any]] = []
        self.total_budget: float = 0.0
        self.plan: list[StagePlan] = []
        self.ended_at: list[float] = []
        self.values: list[tuple[str, StageValues]] = []
        # solution_found reports no key, so the running stage supplies it.
        self.running_key: str = ""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        self.total_budget = total_budget
        self.plan = stages
        self.events.append(("run_started", len(stages)))

    def stage_started(self, index: int, key: str) -> None:
        self.events.append(("stage_started", key))
        self.running_key = key

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        self.events.append(("stage_finished", key))
        self.ended_at.append(elapsed)

    def solution_found(self, count: int, values: StageValues) -> None:
        self.events.append(("solution_found", count))
        self.values.append((self.running_key, values))

    def stage_values(self, key: str, values: StageValues) -> None:
        self.values.append((key, values))

    def heartbeat(self, elapsed: float) -> None:
        self.events.append(("heartbeat", elapsed))

    def command(self) -> str | None:
        return None


def solve(
    model: PDTFModel, control: SolveControl | None = None, *, no_time_limit: bool = False
) -> None:
    settings = build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=no_time_limit,
    )
    model.solve(settings, control=control)


def test_a_solve_without_a_control_is_unchanged() -> None:
    model = build_model()
    solve(model)

    assert model.solved_successfully
    assert set(model.stage_statuses) == {"1", "2", "3", "4"}


def test_the_control_is_told_the_plan_before_the_first_stage() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    assert control.events[0] == ("run_started", 4)
    assert control.total_budget == 20.0
    assert [stage.key for stage in control.plan] == ["1", "2", "3", "4"]
    assert [stage.label for stage in control.plan][0] == "Satisfação global"
    assert [stage.label for stage in control.plan][-1] == "Equilíbrio da fragmentação"


def test_every_stage_reports_its_start_and_its_finish() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    started = [key for name, key in control.events if name == "stage_started"]
    finished = [key for name, key in control.events if name == "stage_finished"]
    assert started == ["1", "2", "3", "4"]
    assert finished == ["1", "2", "3", "4"]
    # The bar paints each objective's band up to where the last one ended, so
    # these have to climb.
    assert control.ended_at == sorted(control.ended_at)


def test_incumbents_are_reported_as_they_are_found() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    counts = [count for name, count in control.events if name == "solution_found"]
    assert counts, "the solver found no solution to report"
    # The count belongs to one objective, so it climbs by one and restarts at
    # 1 for the next: it is what enables Skip, which applies to that objective.
    assert counts[0] == 1
    for previous, current in zip(counts, counts[1:]):
        assert current in (1, previous + 1)


class ScriptedControl(RecordingControl):
    """Issues one command, once, from a chosen point in the run.

    The test instance solves in milliseconds, far too fast to race a command
    into a running search from another thread. Commanding from a stage boundary
    instead is deterministic and exercises the same branches.

    Args:
        command: "SKIP" or "ABORT"
        from_stage: Index of the objective the command lands in front of. 0 is
            before anything has been solved, so nothing can be kept.
    """

    def __init__(self, command: str, *, from_stage: int) -> None:
        super().__init__()
        self._command = command
        self._from_stage = from_stage
        self._stage_index = 0
        self.issued = False

    def stage_started(self, index: int, key: str) -> None:
        super().stage_started(index, key)
        self._stage_index = index

    def command(self) -> str | None:
        if self.issued or self._stage_index < self._from_stage:
            return None
        self.issued = True
        return self._command


def test_an_abort_keeps_the_solution_so_far_and_skips_the_rest() -> None:
    model = build_model()
    solve(model, ScriptedControl("ABORT", from_stage=2))

    assert model.final_status == "ABORTED"
    assert model.solved_successfully, "an aborted run must still report its solution"
    assert model.stage_statuses["1"] in ("OPTIMAL", "FEASIBLE")
    assert model.stage_statuses["3"] == "SKIPPED"
    assert model.stage_statuses["4"] == "SKIPPED"
    # The reporter refuses to build tables for a model that did not solve.
    assert SolutionReporter(model).reports()["global_results"]


def test_an_abort_before_anything_is_solved_is_a_model_state_error() -> None:
    model = build_model()
    with pytest.raises(ModelStateError):
        solve(model, ScriptedControl("ABORT", from_stage=0))


def test_a_failed_stage_logs_english_and_tells_the_user_in_portuguese() -> None:
    model = build_model()
    with pytest.raises(ModelStateError) as excinfo:
        solve(model, ScriptedControl("ABORT", from_stage=0))

    assert str(excinfo.value).startswith("[MODEL ERROR] Run aborted")
    assert excinfo.value.user_message.startswith("A execução foi interrompida")
    assert any("Run aborted" in line for line in model.logger.lines())


def test_a_skip_leaves_that_objective_and_runs_the_next_one() -> None:
    model = build_model()
    solve(model, ScriptedControl("SKIP", from_stage=1))

    assert model.solved_successfully
    assert model.final_status != "ABORTED"
    assert set(model.stage_statuses) == {"1", "2", "3", "4"}
    assert model.stage_statuses["2"] == "SKIPPED"
    assert model.stage_statuses["3"] in ("OPTIMAL", "FEASIBLE")


def test_a_run_without_a_time_limit_spends_no_budget_and_announces_none() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control, no_time_limit=True)

    assert model.solved_successfully
    # 0 is what tells the bar it has nothing to fill towards.
    assert control.total_budget == 0.0
    for key in ("1", "2", "3", "4"):
        assert model.metrics[f"max_time_obj_{key}"] == PDTFModel.NO_LIMIT_LABEL
        assert model.stage_statuses[key] == "OPTIMAL"


def test_an_abort_still_ends_a_run_without_a_time_limit() -> None:
    model = build_model()
    solve(model, ScriptedControl("ABORT", from_stage=2), no_time_limit=True)

    assert model.final_status == "ABORTED"
    assert model.stage_statuses["3"] == "SKIPPED"


def test_a_skip_before_anything_is_solved_is_a_timeout() -> None:
    model = build_model()
    with pytest.raises(SolverTimeLimitError) as excinfo:
        solve(model, ScriptedControl("SKIP", from_stage=0))

    assert "skipped" in str(excinfo.value).lower()


class FailingControl(RecordingControl):
    """Raises on the first poll of the search, as one over a lost Redis would.

    The first incumbent holds the worker for a second, so the search is still
    running when the poll raises: the instance alone solves in milliseconds.
    """

    HOLD_SECONDS: float = 1.0

    def __init__(self) -> None:
        super().__init__()
        self.held: bool = False
        self.polls: int = 0

    def solution_found(self, count: int, values: StageValues) -> None:
        super().solution_found(count, values)
        if not self.held:
            self.held = True
            time.sleep(self.HOLD_SECONDS)

    def command(self) -> str | None:
        # The first call is the pending-command check before the worker starts.
        self.polls += 1
        if self.polls > 1:
            raise ConnectionError("redis down")
        return None


def test_a_control_that_raises_does_not_leave_the_search_running() -> None:
    """The worker thread must end with the stage, not with its budget."""
    model = build_model()
    before: set[str] = {thread.name for thread in threading.enumerate()}

    with pytest.raises(ConnectionError):
        solve(model, FailingControl(), no_time_limit=True)

    orphans: list[threading.Thread] = [
        thread for thread in threading.enumerate()
        if thread.name not in before and thread.is_alive()
    ]
    assert orphans == []
