"""Regression tests for the referential check on Preferences.

A preference for a class that is not offered used to be dropped without a word,
leaving the pair on the bare eligibility weight while the run still reported
OPTIMAL.
"""
import pytest

from src.data import Data
from src.utils.exceptions import DataValidationError
from tests.builders import discipline, klass, make_data, preference, professor

BASE_PROFS = [professor("A"), professor("B")]
BASE_DISCS = [discipline("DA")]
BASE_ELIGIBILITY = {"A": ["DA"], "B": ["DA"]}


def build(prefs: list[list[object]], classes: list[list[object]] | None = None) -> Data:
    return make_data(
        profs=BASE_PROFS,
        discs=BASE_DISCS,
        classes=classes if classes is not None else [klass("DA", semester=1, number=1)],
        prefs=prefs,
        eligibility=BASE_ELIGIBILITY,
    )


def test_preference_for_an_existing_class_is_kept() -> None:
    data: Data = build([preference("A", "DA", semester=1, number=1, value=7)])

    class_id: int = data.class_to_id[(1, data.disc_to_id["DA"], 1)]
    assert data.prof_pref[(data.prof_to_id["A"], class_id)] == 7


def test_preference_for_an_unknown_class_number_is_rejected() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        build([preference("A", "DA", semester=1, number=2, value=7)])

    errors: list[str] = excinfo.value.errors
    assert any("which the Classes spreadsheet does not offer" in e for e in errors)
    assert any("class number '2' of discipline 'DA' in semester 1" in e for e in errors)


def test_preference_for_the_wrong_semester_is_rejected() -> None:
    """The discipline and the turma number both exist.

    Just not together, in semester 2.
    """
    with pytest.raises(DataValidationError) as excinfo:
        build([preference("A", "DA", semester=2, number=1, value=7)])

    assert any("in semester 2" in e for e in excinfo.value.errors)


def test_unknown_discipline_is_reported_once_not_twice() -> None:
    """An unknown discipline cannot also be looked up in the class list."""
    with pytest.raises(DataValidationError) as excinfo:
        build([preference("A", "DB", semester=1, number=1, value=7)])

    errors: list[str] = excinfo.value.errors
    assert any("refers to discipline alias 'DB'" in e for e in errors)
    assert not any("which the Classes spreadsheet does not offer" in e for e in errors)


def test_every_offered_turma_is_accepted() -> None:
    data: Data = build(
        [
            preference("A", "DA", semester=1, number=1, value=7),
            preference("A", "DA", semester=1, number=2, value=3),
        ],
        classes=[klass("DA", semester=1, number=1), klass("DA", semester=1, number=2)],
    )

    assert len(data.prof_pref) == 2
