"""Tests for the numeric ranges the model's variable domains assume

The model divides by a discipline's hours, bounds W_p by WEIGHT_MAX, reads
the hour caps as integers and sums a professor's minimum loads over the
semesters they are active in. A value outside those ranges has to be an S4
or V4 at the cell, not a crash or a bare INFEASIBLE inside the model.
"""
from collections.abc import Sequence
from typing import Any

import pytest

from src.data.constants import Constants
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, Problem, Sheet
from tests.builders import discipline, klass, make_data, preference, professor


def problems_of(**kwargs: Any) -> list[Problem]:
    """Builds the instance and returns what validation rejected it for."""
    base: dict[str, Any] = dict(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA")],
        eligibility={"A": ["DA"]},
    )
    base.update(kwargs)
    with pytest.raises(DataValidationError) as excinfo:
        make_data(**base)
    return list(excinfo.value.problems)


def only(problems: Sequence[Problem], code: Code) -> Problem:
    matching: list[Problem] = [problem for problem in problems if problem.code is code]
    assert len(matching) == 1, [problem.message for problem in problems]
    return matching[0]


def test_a_discipline_of_zero_hours_is_rejected_before_the_model() -> None:
    problem: Problem = only(problems_of(discs=[discipline("DA", hours=0)]), Code.S4)

    assert problem.targets[0].sheet is Sheet.DISCIPLINES
    assert problem.targets[0].line == 2
    assert "fora do intervalo" in problem.problem


def test_a_preference_above_the_weight_cap_is_rejected() -> None:
    problem: Problem = only(
        problems_of(prefs=[preference("A", "DA", value=Constants.WEIGHT_MAX + 1)]), Code.S4
    )

    assert problem.targets[0].sheet is Sheet.PREFERENCES
    assert str(Constants.WEIGHT_MAX) in problem.problem


def test_a_preference_at_the_cap_is_accepted() -> None:
    make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=Constants.WEIGHT_MAX)],
        eligibility={"A": ["DA"]},
    )


def test_a_preference_of_zero_states_none_and_is_accepted() -> None:
    make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=0)],
        eligibility={"A": ["DA"]},
    )


def test_an_active_flag_other_than_0_or_1_is_rejected() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), active=(2, 1))]), Code.S4
    )

    assert problem.targets[0].sheet is Sheet.PROFESSORS
    assert f"{Constants.PROF_ACTIVE} 1" in problem.problem


def test_a_fractional_hour_cap_is_rejected_rather_than_truncated() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), max_TO=4.5)]), Code.S4
    )

    assert "não é um número inteiro" in problem.problem


def test_a_fractional_negative_cap_is_reported_once() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), max_TO=-0.5)]), Code.S4
    )

    assert "não é um número inteiro" in problem.problem


def test_a_negative_cap_is_rejected() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), max_DELTA=-1)]), Code.S4
    )

    assert Constants.PROF_MAX_DELTA in problem.problem


def test_a_minimum_load_in_an_inactive_semester_is_rejected() -> None:
    """Otherwise ATL_min_p carries it onto the active semester."""
    problem: Problem = only(
        problems_of(
            profs=[professor("A", min_load=(4, 4), active=(1, 0))],
            classes=[klass("DA", semester=1, number=1), klass("DA", semester=1, number=2)],
        ),
        Code.V4,
    )

    assert "inativo" in problem.problem
    assert "semestre 2" in problem.problem
    assert problem.targets[0].sheet is Sheet.PROFESSORS


def test_the_inactive_semester_load_is_not_also_an_annual_shortfall() -> None:
    """ATL_min_p still counts that semester; the annual V4 would restate it."""
    problems: list[Problem] = problems_of(
        profs=[professor("A", min_load=(4, 4), active=(1, 0))],
        classes=[klass("DA", semester=1, number=1)],
    )

    v4: Problem = only(problems, Code.V4)
    assert "inativo" in v4.problem
