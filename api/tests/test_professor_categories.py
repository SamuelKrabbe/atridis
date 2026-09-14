"""Tests for the professor categories a run leaves out of the objectives

The category is a column of the Professors sheet, but which categories are
left out is a setting of the run, so the same professor can be in `P_sat` on
one run and out of it on the next.
"""
from collections.abc import Iterable, Sequence
from typing import Any

import pytest
from pandas._libs.parsers import STR_NA_VALUES

from src.api_deps import split_categories
from src.config import DEFAULTS
from src.data.constants import Constants
from src.model import TCCModel
from src.utils.exceptions import DataValidationError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, ErrorTarget, Problem, Sheet
from tests.builders import discipline, klass, make_data, professor


def satisfaction_aliases(
    profs: Sequence[Sequence[Any]],
    excluded_categories: Iterable[str] = DEFAULTS.excluded_categories,
) -> set[str]:
    """Aliases of the professors the satisfaction objectives range over

    Every professor carries a minimum load and has a class of their own to
    meet it with, so the category is the only thing that can leave one out.
    """
    data = make_data(
        profs=[list(row) for row in profs],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=n) for n in range(1, len(profs) + 1)],
        eligibility={str(row[1]): ["DA"] for row in profs},
        excluded_categories=excluded_categories,
    )
    model = TCCModel(data, ExecutionLogger())
    model.build()
    return {data.id_to_prof[prof_id] for prof_id in model.P_sat}


def test_the_default_leaves_out_substitutes_volunteers_and_externals() -> None:
    assert satisfaction_aliases([
        professor("A", category="Q", min_load=(4, 0)),
        professor("B", category="S", min_load=(4, 0)),
        professor("C", category="V", min_load=(4, 0)),
        professor("D", category="E", min_load=(4, 0)),
    ]) == {"A"}


def test_the_alias_plays_no_part() -> None:
    """An alias holding "SUBST" names no substitute unless the category does."""
    assert satisfaction_aliases([professor("SUBST1", category="Q", min_load=(4, 0))]) == {
        "SUBST1"
    }


def test_a_given_set_replaces_the_default() -> None:
    assert satisfaction_aliases(
        [
            professor("A", category="Q", min_load=(4, 0)),
            professor("B", category="S", min_load=(4, 0)),
        ],
        excluded_categories=["Q"],
    ) == {"B"}


def test_an_empty_set_leaves_every_professor_in() -> None:
    assert satisfaction_aliases(
        [
            professor("A", category="Q", min_load=(4, 0)),
            professor("B", category="E", min_load=(4, 0)),
        ],
        excluded_categories=[],
    ) == {"A", "B"}


def test_categories_match_regardless_of_case_and_padding() -> None:
    assert satisfaction_aliases(
        [
            professor("A", category="Q", min_load=(4, 0)),
            professor("B", category=" s ", min_load=(4, 0)),
        ],
        excluded_categories=[" S"],
    ) == {"A"}


def test_a_category_no_one_knows_yet_is_left_in_by_default() -> None:
    assert satisfaction_aliases([
        professor("A", category="Q", min_load=(4, 0)),
        professor("B", category="X", min_load=(4, 0)),
    ]) == {"A", "B"}


def test_a_blank_category_is_reported_at_its_row() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A"), professor("B", category="")],
            discs=[discipline("DA")],
            classes=[klass("DA")],
            eligibility={"A": ["DA"], "B": ["DA"]},
        )

    problem: Problem = next(p for p in excinfo.value.problems if p.code is Code.S3)

    assert problem.targets == (ErrorTarget(sheet=Sheet.PROFESSORS, line=3),)
    assert problem.fix is not None and "NA" in problem.fix


def category_problems(category: str) -> list[Problem]:
    """The S4 problems a second professor holding this category raises"""
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A"), professor("B", category=category)],
            discs=[discipline("DA")],
            classes=[klass("DA")],
            eligibility={"A": ["DA"], "B": ["DA"]},
        )
    return [p for p in excinfo.value.problems if p.code is Code.S4]


@pytest.mark.parametrize("category", ["NA", "Na", "null", " None ", "n/a", "#N/A"])
def test_a_category_spelled_like_an_empty_cell_is_reported(category: str) -> None:
    """pandas reads these as a blank cell, some of them only in one case."""
    (problem,) = category_problems(category)

    assert problem.targets == (ErrorTarget(sheet=Sheet.PROFESSORS, line=3),)


def test_a_category_holding_a_comma_is_reported() -> None:
    """The excluded categories reach the API as one comma-separated value."""
    (problem,) = category_problems("S,V")

    assert "comma" in problem.problem


def test_the_reserved_spellings_are_the_ones_pandas_reads_as_empty() -> None:
    assert Constants.RESERVED_CATEGORY_CODES == {
        spelling.upper() for spelling in STR_NA_VALUES if spelling
    }


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("S,V,E", ["S", "V", "E"]),
        (" S , v ,", ["S", "v"]),
        ("", []),
    ],
)
def test_the_query_parameter_splits_on_commas(query: str, expected: list[str]) -> None:
    """An empty string has to mean "none": a repeated list parameter sent
    with no values would fall back to the default instead.
    """
    assert split_categories(query) == expected
