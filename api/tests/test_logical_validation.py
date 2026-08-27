"""
Tests for V3, the check that every class has at least one professor able to take it.

A class preassigned to a professor who is inactive that semester is the same failure -- the
whole W_cp column is zero -- so V3 must report it once, as the preassignment case, and not
also as the generic "no eligible professor", which sends the user to the eligibility matrix
where the mistake is not.
"""
import pytest

from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, Problem, Sheet
from tests.builders import discipline, klass, make_data, professor


def build(*, active: tuple[int, int], preassigned: str = "", eligible: bool = True) -> None:
    make_data(
        profs=[professor("A", active=active)],
        discs=[discipline("DA")],
        classes=[klass("DA", semester=1, number=1, preassigned=preassigned)],
        eligibility={"A": ["DA"]} if eligible else {},
    )


def test_class_with_no_eligible_professor_is_rejected() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        build(active=(1, 1), eligible=False)

    problems: tuple[Problem, ...] = excinfo.value.problems
    assert any(p.code is Code.V3 for p in problems)
    assert any(
        "has no professor with an assignment weight greater than zero" in p.problem
        for p in problems
    )


def test_preassignment_to_an_inactive_professor_is_reported_as_such() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        build(active=(0, 1), preassigned="A")

    v3: list[Problem] = [p for p in excinfo.value.problems if p.code is Code.V3]

    assert len(v3) == 1
    assert "is preassigned to professor 'A', who is marked inactive in semester 1" in v3[0].problem
    assert "has no professor with an assignment weight" not in v3[0].problem


def test_the_preassignment_case_points_at_the_class_and_the_professor() -> None:
    """Either row can hold the mistake: the wrong name, or the wrong active flag."""
    with pytest.raises(DataValidationError) as excinfo:
        build(active=(0, 1), preassigned="A")

    v3: Problem = next(p for p in excinfo.value.problems if p.code is Code.V3)

    assert [t.sheet for t in v3.targets] == [Sheet.CLASSES, Sheet.PROFESSORS]
    assert [t.line for t in v3.targets] == [2, 2]


def test_v3_targets_the_csv_line_of_every_unassignable_class() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A")],
            discs=[discipline("DA")],
            classes=[
                klass("DA", semester=1, number=1),
                klass("DA", semester=1, number=2),
            ],
            eligibility={"A": []},
        )

    lines: list[int | None] = [
        target.line
        for problem in excinfo.value.problems
        if problem.code is Code.V3
        for target in problem.targets
        if target.sheet is Sheet.CLASSES
    ]

    # Two data rows, under a header that occupies CSV line 1
    assert lines == [2, 3]
