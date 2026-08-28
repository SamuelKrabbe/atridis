"""Tests for the control a running solve reports to and takes orders from.

The model runs each objective in a worker thread so a command can stop it
mid-search. These tests drive that loop with scripted controls instead of a
real Redis, which is also the only way to make "skip" deterministic.
"""
from typing import Any

import pytest

from src.model import TCCModel
from src.model.control import SolveControl, StagePlan
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, preference, professor


def build_model() -> TCCModel:
    """A four-professor instance, solved in well under a second."""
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
    model = TCCModel(data, ExecutionLogger())
    model.build()
    return model


class RecordingControl:
    """Records every callback and never issues a command."""

    def __init__(self) -> None:
        self.events: list[tuple[str, Any]] = []
        self.total_budget: float = 0.0
        self.plan: list[StagePlan] = []

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        self.total_budget = total_budget
        self.plan = stages
        self.events.append(("run_started", len(stages)))

    def stage_started(self, index: int, key: str, budget: float) -> None:
        self.events.append(("stage_started", key))

    def stage_finished(self, key: str, status: str) -> None:
        self.events.append(("stage_finished", key))

    def solution_found(self, count: int) -> None:
        self.events.append(("solution_found", count))

    def heartbeat(self, elapsed: float) -> None:
        self.events.append(("heartbeat", elapsed))

    def command(self) -> str | None:
        return None


def solve(model: TCCModel, control: SolveControl | None = None) -> None:
    kwargs: dict[str, Any] = dict(
        solver_max_time=20.0, solver_debug_mode=False,
        loosen_obj1=1.0, loosen_obj2=1.0, loosen_obj3=0,
    )
    if control is not None:
        kwargs["control"] = control
    model.solve(**kwargs)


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
    assert [stage.label for stage in control.plan][0] == "Global satisfaction"
    assert sum(stage.share for stage in control.plan) == pytest.approx(1.0)


def test_every_stage_reports_its_start_and_its_finish() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    started = [key for name, key in control.events if name == "stage_started"]
    finished = [key for name, key in control.events if name == "stage_finished"]
    assert started == ["1", "2", "3", "4"]
    assert finished == ["1", "2", "3", "4"]


def test_incumbents_are_reported_as_they_are_found() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    counts = [count for name, count in control.events if name == "solution_found"]
    assert counts, "the solver found no solution to report"
    # The count belongs to one objective, so it climbs by one and restarts at
    # 1 for the next: it is what enables Skip, which applies to that objective
    assert counts[0] == 1
    for previous, current in zip(counts, counts[1:]):
        assert current in (1, previous + 1)
