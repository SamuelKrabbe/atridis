"""
Regression tests for the order of the alias checks in DataValidator.validate().

The UI does not upload the eligibility CSV the user imported, it regenerates it with one
column per Disciplines row. Two rows sharing an alias therefore produce two identical
columns, and the duplicate-header check used to raise on its own -- pointing the user at a
file they cannot edit, and never naming the Disciplines row responsible for it.
"""
import pandas as pd
import pytest

from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from tests.builders import SEMESTERS, discipline, klass, make_data, preference, professor


def test_duplicate_discipline_alias_names_the_disciplines_row() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A")],
            discs=[discipline("DA"), discipline("DA")],
            classes=[klass("DA")],
            eligibility={"A": ["DA"]},
        )

    errors: list[str] = excinfo.value.errors
    assert any(
        "Duplicate discipline found in the 'Disciplines' spreadsheet" in e
        and "on CSV lines: 2, 3" in e
        for e in errors
    )
    assert any("Duplicate column header 'DA'" in e for e in errors)


def test_duplicate_professor_alias_does_not_stop_the_report() -> None:
    """A duplicate professor alias only duplicates an eligibility *row*, so it must join the
    report rather than trigger the duplicate-column raise."""
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A"), professor("A")],
            discs=[discipline("DA")],
            classes=[klass("DA")],
            prefs=[preference("A", "DB")],
            eligibility={"A": ["DA"]},
        )

    errors: list[str] = excinfo.value.errors
    assert any("Duplicate professor found in the 'Professors' spreadsheet" in e for e in errors)
    assert any("refers to discipline alias 'DB'" in e for e in errors)


def test_duplicate_alias_without_a_duplicate_column_reports_everything() -> None:
    """The CLI path reads the eligibility CSV as written, so a duplicate Disciplines alias
    can reach validate() with a well-formed matrix. The rest of the report must survive."""
    profs: pd.DataFrame = pd.DataFrame(
        [professor("A")], columns=pd.Index(range(5 + 2 * len(SEMESTERS)))
    )
    discs: pd.DataFrame = pd.DataFrame(
        [discipline("DA"), discipline("DA")], columns=pd.Index(range(3))
    )
    classes: pd.DataFrame = pd.DataFrame([klass("DA")], columns=pd.Index(range(6)))
    prefs: pd.DataFrame = pd.DataFrame([preference("A", "DB")], columns=pd.Index(range(5)))
    eligibility: pd.DataFrame = pd.DataFrame(
        [[1]], index=pd.Index(["A"]), columns=pd.Index(["DA"])
    )

    with pytest.raises(DataValidationError) as excinfo:
        DataLoader(
            default_max_TO=100,
            default_max_DELTA=8,
            default_max_DR=2,
            default_max_PDS=2,
            profs=profs,
            discs=discs,
            classes=classes,
            prefs=prefs,
            eligibility=eligibility,
            semesters=list(SEMESTERS),
        )

    errors: list[str] = excinfo.value.errors
    assert any("Duplicate discipline found in the 'Disciplines' spreadsheet" in e for e in errors)
    assert any("refers to discipline alias 'DB'" in e for e in errors)
