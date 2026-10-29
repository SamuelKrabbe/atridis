"""Unit tests for W_cp, the weight matrix built in Data._build_params

A wrong weight never fails loudly, it just produces a different "optimal"
solution, so each rung of the ladder gets its own test.
"""
import pytest

from src.data import Data
from src.data.constants import Constants
from tests.builders import discipline, klass, make_data, preference, professor


def weight(data: Data, disc_alias: str, prof_alias: str, *, semester: int = 1,
           number: int = 1) -> int:
    class_id: int = data.class_to_id[
        (number, data.disc_to_id[disc_alias], semester)
    ]
    return data.W_cp[(class_id, data.prof_to_id[prof_alias])]


def test_inactive_professor_gets_zero_even_when_eligible_and_preferring() -> None:
    """The activity gate is the first rung: it outranks preference and
    eligibility alike.
    """
    data: Data = make_data(
        profs=[professor("A", active=(0, 1)), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=10)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "A") == Constants.WEIGHT_ZERO
    assert weight(data, "DA", "B") == 1


def test_preassigned_class_is_exclusive_to_its_professor() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="A")],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "A") == Constants.WEIGHT_PREASSIGNED
    assert weight(data, "DA", "B") == Constants.WEIGHT_ZERO


def test_preassignment_outranks_another_professors_preference() -> None:
    """B asked for the class at the top weight, but it is already spoken for."""
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="A")],
        prefs=[preference("B", "DA", value=10)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "B") == Constants.WEIGHT_ZERO


@pytest.mark.parametrize(
    ("stated", "expected"),
    [
        (10, 10),
        # Below WEIGHT_MIN_PREF it would rank under the nudge given to
        # someone who never asked.
        (1, Constants.WEIGHT_MIN_PREF),
    ],
)
def test_stated_preference_is_used_and_floored(stated: int, expected: int) -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=stated)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "A") == expected


def test_preference_applies_even_when_the_professor_is_not_eligible() -> None:
    """The ladder never reaches E_pd once a preference exists, so asking for a
    class can get a professor a discipline they were never marked eligible for.
    """
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=7)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A") == 7


def test_sibling_class_of_same_discipline_gets_the_nudge() -> None:
    """Preferring turma 1 signals willingness to teach the discipline, so
    turma 2 is opened.
    """
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        prefs=[preference("A", "DA", number=1, value=9)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A", number=1) == 9
    assert weight(data, "DA", "A", number=2) == Constants.WEIGHT_MIN_PREF


def test_nudge_crosses_semesters() -> None:
    """The formulation's rule takes a sibling class in any semester."""
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", semester=1), klass("DA", semester=2)],
        prefs=[preference("A", "DA", semester=1, value=9)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A", semester=2) == Constants.WEIGHT_MIN_PREF


def test_nudge_does_not_reach_a_semester_the_professor_is_inactive_in() -> None:
    """Rule 1 still comes first."""
    data: Data = make_data(
        profs=[professor("A", active=(1, 0)), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", semester=1), klass("DA", semester=2)],
        prefs=[preference("A", "DA", semester=1, value=9)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A", semester=2) == Constants.WEIGHT_ZERO


def test_nudge_does_not_cross_disciplines() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA"), discipline("DB")],
        classes=[klass("DA"), klass("DB")],
        prefs=[preference("A", "DA", value=9)],
        eligibility={"B": ["DA", "DB"]},
    )

    assert weight(data, "DB", "A") == Constants.WEIGHT_ZERO


def test_eligibility_is_the_fallback_and_ineligibility_is_zero() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        eligibility={"A": ["DA"]},
    )

    assert weight(data, "DA", "A") == 1
    assert weight(data, "DA", "B") == Constants.WEIGHT_ZERO
