"""Unit tests for SolutionChecker, which recomputes R1-R7 on an assignment

A rule it misses means the comparison tables benchmark an illegal solution.
Each test breaks one rule and asserts on that rule's code.
"""
from collections.abc import Iterable, Sequence
from typing import Any

import pandas as pd

from src.data import Data
from src.model.checker import SolutionChecker
from src.utils.problems import Code, Problem, Sheet
from tests.builders import discipline, klass, make_data, professor


def solution(rows: Iterable[Sequence[Any]]) -> pd.DataFrame:
    """Semestre, Disciplina, Turma, Professor atribuído

    Read by position, as uploads are
    """
    return pd.DataFrame(list(rows), columns=pd.Index(range(4)))


def check(data: Data, rows: Iterable[Sequence[Any]]) -> list[Problem]:
    return SolutionChecker(data).check(solution(rows))


def codes(data: Data, rows: Iterable[Sequence[Any]]) -> list[Code]:
    return [problem.code for problem in check(data, rows)]


def two_classes_data(**prof_kwargs: Any) -> Data:
    return make_data(
        profs=[professor("A", **prof_kwargs), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )


def test_a_legal_solution_reports_nothing() -> None:
    data: Data = two_classes_data()

    assert check(data, [(1, "DA", 1, "A"), (1, "DA", 2, "B")]) == []


def test_unassigned_class_is_R1() -> None:
    data: Data = two_classes_data()

    problems: list[Problem] = check(data, [(1, "DA", 1, "A")])

    assert [p.code for p in problems] == [Code.R1]
    # The class that went unassigned is the row the user has to look at.
    assert problems[0].targets[0].sheet is Sheet.CLASSES
    assert problems[0].targets[0].line == 3


def test_class_listed_twice_is_reported_before_the_rules() -> None:
    data: Data = two_classes_data()

    assert Code.A2 in codes(data, [(1, "DA", 1, "A"), (1, "DA", 1, "B"), (1, "DA", 2, "B")])


def test_unknown_alias_is_reported_as_an_unrecognized_row() -> None:
    data: Data = two_classes_data()

    problems: list[Problem] = check(data, [(1, "DA", 1, "NOBODY"), (1, "DA", 2, "B")])

    assert problems[0].code is Code.A1
    # Nothing in the sheets is wrong, so there is nowhere to send the user.
    assert problems[0].targets == ()


def test_ineligible_pair_is_R2() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        eligibility={"B": ["DA"]},
    )

    problems: list[Problem] = check(data, [(1, "DA", 1, "A")])
    r2: Problem = next(p for p in problems if p.code is Code.R2)

    # The missing tick is in the matrix, so R2 points at the class and at
    # that cell.
    assert [t.sheet for t in r2.targets] == [Sheet.CLASSES, Sheet.ELIGIBILITY]
    assert (r2.targets[1].row_key, r2.targets[1].col_key) == ("A", "DA")


def test_preassigned_class_given_to_someone_else_is_reported() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="A")],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert Code.PRE in codes(data, [(1, "DA", 1, "B")])


def test_load_below_the_minimum_is_R3() -> None:
    data: Data = two_classes_data(min_load=(4, 0))

    problems: list[Problem] = check(data, [(1, "DA", 1, "B"), (1, "DA", 2, "B")])
    r3: Problem = next(p for p in problems if p.code is Code.R3)

    assert r3.targets[0].sheet is Sheet.PROFESSORS
    # An audit of someone else's solution names no edit to make.
    assert r3.fix is None


def test_overload_above_the_limit_is_R4() -> None:
    data: Data = two_classes_data(max_TO=0)

    assert Code.R4 in codes(data, [(1, "DA", 1, "A"), (1, "DA", 2, "B")])


def test_semester_imbalance_above_the_limit_is_R5() -> None:
    data: Data = make_data(
        profs=[professor("A", max_DELTA=0), professor("B")],
        discs=[discipline("DA"), discipline("DB")],
        classes=[klass("DA", semester=1), klass("DB", semester=2)],
        eligibility={"A": ["DA", "DB"], "B": ["DA", "DB"]},
    )

    assert Code.R5 in codes(data, [(1, "DA", 1, "A"), (2, "DB", 1, "B")])


def test_too_many_PDS_classes_in_one_semester_is_R6() -> None:
    """R6 caps PDS classes per semester, across both halves of the course."""
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("PDS1"), discipline("PDS2")],
        classes=[
            klass("PDS1", number=1), klass("PDS1", number=2), klass("PDS2", number=1)
        ],
        eligibility={"A": ["PDS1", "PDS2"], "B": ["PDS1", "PDS2"]},
        max_PDS=2,
    )

    assert Code.R6 in codes(
        data, [(1, "PDS1", 1, "A"), (1, "PDS1", 2, "A"), (1, "PDS2", 1, "A")]
    )


def test_repeating_a_discipline_beyond_the_cap_is_R7() -> None:
    data: Data = two_classes_data(max_DR=1)

    assert Code.R7 in codes(data, [(1, "DA", 1, "A"), (1, "DA", 2, "A")])


def test_PDS_disciplines_are_exempt_from_R7() -> None:
    """R6 already caps them per semester; counting them again per year would
    charge twice.
    """
    data: Data = make_data(
        profs=[professor("A", max_DR=1), professor("B")],
        discs=[discipline("PDS1")],
        classes=[klass("PDS1", number=1), klass("PDS1", number=2)],
        eligibility={"A": ["PDS1"], "B": ["PDS1"]},
        max_PDS=2,
    )

    assert Code.R7 not in codes(data, [(1, "PDS1", 1, "A"), (1, "PDS1", 2, "A")])


def test_an_unrecognized_row_names_its_csv_line_and_the_alias() -> None:
    data: Data = two_classes_data()

    problems: list[Problem] = check(data, [(1, "DA", 1, "A"), (1, "DA", 2, "NOBODY")])

    # Header on line 1, so the second data row is line 3.
    assert "linha 3" in problems[0].problem
    assert "'NOBODY'" in problems[0].problem
    assert "KeyError" not in problems[0].problem


def test_R2_names_an_inactive_semester_when_that_is_the_cause() -> None:
    data: Data = make_data(
        profs=[professor("A", active=(0, 1)), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    problems: list[Problem] = check(data, [(1, "DA", 1, "A")])
    r2: Problem = next(p for p in problems if p.code is Code.R2)

    assert "inativo" in r2.problem
    assert "não é elegível" not in r2.problem
    assert [t.sheet for t in r2.targets] == [Sheet.CLASSES, Sheet.PROFESSORS]


def test_a_preassigned_class_given_away_is_PRE_alone_not_R2_too() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="B")],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    found: set[Code] = codes(data, [(1, "DA", 1, "A")])

    assert Code.PRE in found
    assert Code.R2 not in found


def test_a_blank_professor_cell_is_named_as_blank_not_as_nan() -> None:
    data: Data = two_classes_data()

    problems: list[Problem] = check(data, [(1, "DA", 1, None), (1, "DA", 2, "B")])
    a1: Problem = next(p for p in problems if p.code is Code.A1)

    assert "vazia" in a1.problem
    assert "'nan'" not in a1.problem
