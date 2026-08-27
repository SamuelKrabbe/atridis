"""
Tests for V3, the check that every class has at least one professor able to take it.

A class preassigned to a professor who is inactive that semester is the same failure -- the
whole W_cp column is zero -- so V3 must report it once, as the preassignment case, and not
also as the generic "no eligible professor", which sends the user to the eligibility matrix
where the mistake is not.
"""
import pytest

from src.utils.exceptions import DataValidationError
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

    errors: list[str] = excinfo.value.errors
    assert any("Validation (V3) Failed" in e for e in errors)
    assert any("has no professor with an assignment weight greater than zero" in e
               for e in errors)


def test_preassignment_to_an_inactive_professor_is_reported_as_such() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        build(active=(0, 1), preassigned="A")

    errors: list[str] = excinfo.value.errors
    v3_errors: list[str] = [e for e in errors if "Validation (V3) Failed" in e]

    assert len(v3_errors) == 1
    assert "is preassigned to professor 'A', who is marked inactive in semester 1" in v3_errors[0]
    assert "has no professor with an assignment weight" not in v3_errors[0]


def test_v3_names_the_sheet_and_the_csv_line_of_the_class() -> None:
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

    errors: list[str] = excinfo.value.errors
    # The second class sits on the second data row, which is CSV line 3
    assert any("on CSV line 2 in the 'Classes' spreadsheet" in e for e in errors)
    assert any("on CSV line 3 in the 'Classes' spreadsheet" in e for e in errors)
