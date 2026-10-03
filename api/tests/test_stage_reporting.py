"""Tests for what a stage records about its own optimality

A stage reports the bound it proved, how far its value stayed from it, and that
distance as a share of the bound. FEASIBLE says optimality went undemonstrated;
these numbers say by how much.
"""
import math

from src.config import build_solve_settings
from src.model import PDTFModel
from src.model.model import measure_stage, relative_gap
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, preference, professor


def test_the_gap_is_a_share_of_the_bound() -> None:
    assert relative_gap(25.0, 500.0) == 5.0


def test_a_closed_gap_is_zero_whatever_the_bound() -> None:
    assert relative_gap(0.0, 500.0) == 0.0
    assert relative_gap(0.0, 0.0) == 0.0


def test_a_gap_over_a_zero_bound_is_total() -> None:
    # The minimizing objectives run toward zero, so this is reachable.
    assert relative_gap(3.0, 0.0) == 100.0


def test_a_negative_bound_is_read_by_its_magnitude() -> None:
    assert relative_gap(2.0, -8.0) == 25.0


def test_no_proven_bound_means_no_gap() -> None:
    assert relative_gap(None, 500.0) is None
    assert relative_gap(25.0, None) is None


def test_a_scaled_objective_is_read_back_with_its_gap() -> None:
    values = measure_stage("1", scale=100, raw_value=43945, raw_bound=47091)

    assert values.stage_value == 439.45
    assert values.bound == 470.91
    assert values.abs_gap == 31.46
    assert values.rel_gap == 6.68


def test_a_counting_objective_stays_a_whole_number() -> None:
    values = measure_stage("3", scale=1, raw_value=123, raw_bound=118)

    assert values.stage_value == 123
    assert isinstance(values.stage_value, int)
    assert values.abs_gap == 5
    assert values.rel_gap == 4.24


def test_an_unproved_bound_leaves_the_value_but_no_gap() -> None:
    """What the running ladder shows before CP-SAT has proved anything"""
    values = measure_stage("1", scale=100, raw_value=43945, raw_bound=math.inf)

    assert values.stage_value == 439.45
    assert values.bound is None
    assert values.abs_gap is None
    assert values.rel_gap is None


def build_model() -> PDTFModel:
    """A four-professor instance, proved optimal in well under a second"""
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


def test_every_stage_records_its_bound_and_both_gaps() -> None:
    model = build_model()
    model.solve(build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    ))

    for key in ("1", "2", "3", "4"):
        assert model.metrics[f"bound_obj_{key}"] is not None
        assert model.metrics[f"abs_gap_obj_{key}"] is not None
        assert model.metrics[f"gap_obj_{key}"] is not None
        # This instance is small enough that every stage proves optimality, and
        # a proved stage has met its bound.
        assert model.stage_statuses[key] == "OPTIMAL"
        assert model.metrics[f"abs_gap_obj_{key}"] == 0
        assert model.metrics[f"gap_obj_{key}"] == 0


def test_every_stage_keeps_the_solutions_it_visited() -> None:
    model = build_model()
    model.solve(build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    ))

    # What the finished run's ladder reads: the progress record it came from
    # while running is deleted with the job.
    assert set(model.stage_solutions) == {"1", "2", "3", "4"}
    for key in ("1", "2", "3", "4"):
        assert model.stage_solutions[key] > 0
