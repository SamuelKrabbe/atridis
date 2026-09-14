"""Tests for the guards on the professors the objectives range over

Objectives 1 and 2 act on `P_sat`, objectives 3 and 4 on `P_frag`. If either
list comes out empty the model asks CP-SAT for the extreme of an empty set, so
the build has to stop first, with a message rather than an unexplained
INFEASIBLE at objective 1.
"""
import pytest

from src.model import TCCModel
from src.utils.exceptions import DataValidationError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem, Sheet
from tests.builders import discipline, klass, make_data, professor


def build_model(profs: list[list[object]]) -> None:
    data = make_data(
        profs=profs,
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1)],
        eligibility={str(row[1]): ["DA"] for row in profs},
    )
    TCCModel(data, ExecutionLogger()).build()


def test_no_professor_with_a_positive_minimum_load_is_reported() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        build_model([professor("A", min_load=(0, 0))])

    problem: Problem = excinfo.value.problems[0]
    assert problem.code is Code.S9
    assert problem.targets[0].sheet is Sheet.PROFESSORS


def test_a_positive_load_held_only_by_an_excluded_category_is_reported_too() -> None:
    """Substitutes are out of the fairness objectives, so a load of theirs
    leaves the objectives just as empty as no load at all.
    """
    with pytest.raises(DataValidationError) as excinfo:
        build_model([professor("A", category="S", min_load=(4, 0))])

    assert excinfo.value.problems[0].code is Code.S9


def test_one_ordinary_professor_is_enough() -> None:
    build_model([professor("A", min_load=(4, 0))])


def test_no_professor_left_for_the_fragmentation_objectives_is_reported() -> None:
    """A repetition cap of their own takes a professor out of objectives 3 and
    4. With every professor out, N_max is a maximum over nothing.
    """
    with pytest.raises(DataValidationError) as excinfo:
        build_model([professor("A", min_load=(4, 0), max_DR=5)])

    problem: Problem = excinfo.value.problems[0]
    assert problem.code is Code.S9
    assert problem.targets[0].sheet is Sheet.PROFESSORS


def test_one_professor_at_the_default_repetition_cap_is_enough() -> None:
    data = make_data(
        profs=[professor("A", min_load=(4, 0), max_DR=5), professor("B", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1), klass("DA", semester=1, number=2)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )
    TCCModel(data, ExecutionLogger()).build()
