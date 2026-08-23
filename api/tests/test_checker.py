"""
Unit tests for SolutionChecker, which recomputes R1-R10 over a finished assignment.

A rule it misses means the comparison tables benchmark an illegal solution. Each test breaks
one rule and asserts on that rule's tag.
"""
from collections.abc import Iterable, Sequence
from typing import Any

import pandas as pd

from src.data import Data
from src.model.checker import SolutionChecker
from tests.conftest import discipline, klass, make_data, professor


def solution(rows: Iterable[Sequence[Any]]) -> pd.DataFrame:
    """Semestre, Disciplina, Turma, Professor atribuído. Read by position, as uploads are."""
    return pd.DataFrame(list(rows), columns=pd.Index(range(4)))


def tags(data: Data, rows: Iterable[Sequence[Any]]) -> list[str]:
    return SolutionChecker(data).check(solution(rows))


def two_classes_data(**prof_kwargs: Any) -> Data:
    return make_data(
        profs=[professor("A", **prof_kwargs), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )


def test_a_legal_solution_reports_nothing() -> None:
    data: Data = two_classes_data()

    assert tags(data, [(1, "DA", 1, "A"), (1, "DA", 2, "B")]) == []


def test_unassigned_class_is_R1() -> None:
    data: Data = two_classes_data()

    errors: list[str] = tags(data, [(1, "DA", 1, "A")])
    assert any(e.startswith("[R1 ]") for e in errors)


def test_class_listed_twice_is_reported_before_the_rules() -> None:
    data: Data = two_classes_data()

    errors: list[str] = tags(data, [(1, "DA", 1, "A"), (1, "DA", 1, "B"), (1, "DA", 2, "B")])
    assert any("appears more than once" in e for e in errors)


def test_unknown_alias_is_reported_as_an_unrecognized_row() -> None:
    data: Data = two_classes_data()

    errors: list[str] = tags(data, [(1, "DA", 1, "NOBODY"), (1, "DA", 2, "B")])
    assert any("unrecognized reference" in e for e in errors)


def test_ineligible_pair_is_R2() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        eligibility={"B": ["DA"]},
    )

    errors: list[str] = tags(data, [(1, "DA", 1, "A")])
    assert any(e.startswith("[R2 ]") for e in errors)


def test_preassigned_class_given_to_someone_else_is_reported() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="A")],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    errors: list[str] = tags(data, [(1, "DA", 1, "B")])
    assert any(e.startswith("[Preassignment]") for e in errors)


def test_load_below_the_minimum_is_R3() -> None:
    data: Data = two_classes_data(min_load=(4, 0))

    errors: list[str] = tags(data, [(1, "DA", 1, "B"), (1, "DA", 2, "B")])
    assert any(e.startswith("[R3 ]") for e in errors)


def test_overload_above_the_limit_is_R4() -> None:
    data: Data = two_classes_data(max_TO=0)

    errors: list[str] = tags(data, [(1, "DA", 1, "A"), (1, "DA", 2, "B")])
    assert any(e.startswith("[R4 ]") for e in errors)


def test_semester_imbalance_above_the_limit_is_R5() -> None:
    data: Data = make_data(
        profs=[professor("A", max_DELTA=0), professor("B")],
        discs=[discipline("DA"), discipline("DB")],
        classes=[klass("DA", semester=1), klass("DB", semester=2)],
        eligibility={"A": ["DA", "DB"], "B": ["DA", "DB"]},
    )

    errors: list[str] = tags(data, [(1, "DA", 1, "A"), (2, "DB", 1, "B")])
    assert any(e.startswith("[R5 ]") for e in errors)


def test_too_many_PDS_classes_in_one_semester_is_R9() -> None:
    """R9 caps PDS classes per semester, across both halves of the course."""
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("PDS1"), discipline("PDS2")],
        classes=[
            klass("PDS1", number=1), klass("PDS1", number=2), klass("PDS2", number=1)
        ],
        eligibility={"A": ["PDS1", "PDS2"], "B": ["PDS1", "PDS2"]},
        max_PDS=2,
    )

    errors: list[str] = tags(
        data, [(1, "PDS1", 1, "A"), (1, "PDS1", 2, "A"), (1, "PDS2", 1, "A")]
    )
    assert any(e.startswith("[R9 ]") for e in errors)


def test_repeating_a_discipline_beyond_the_cap_is_R10() -> None:
    data: Data = two_classes_data(max_DR=1)

    errors: list[str] = tags(data, [(1, "DA", 1, "A"), (1, "DA", 2, "A")])
    assert any(e.startswith("[R10]") for e in errors)


def test_PDS_disciplines_are_exempt_from_R10() -> None:
    """R9 already caps them per semester; counting them again per year would charge twice."""
    data: Data = make_data(
        profs=[professor("A", max_DR=1), professor("B")],
        discs=[discipline("PDS1")],
        classes=[klass("PDS1", number=1), klass("PDS1", number=2)],
        eligibility={"A": ["PDS1"], "B": ["PDS1"]},
        max_PDS=2,
    )

    errors: list[str] = tags(data, [(1, "PDS1", 1, "A"), (1, "PDS1", 2, "A")])
    assert not any(e.startswith("[R10]") for e in errors)
