"""Tests for the targets DataValidator attaches to its problems.

The frontend turns a target into a jump button, so a wrong sheet, line or
column sends the user to the wrong place -- a failure no assertion on the prose
would catch.
"""
import pandas as pd
import pytest

from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet
from tests.builders import SEMESTERS, discipline, klass, make_data, professor


def load(
    *,
    profs: list[list[object]],
    discs: list[list[object]],
    classes: list[list[object]],
    eligibility: pd.DataFrame,
    prefs: list[list[object]] | None = None,
) -> None:
    """Builds a loader from frames written out by hand.

    For the malformed input make_data cannot express.
    """
    DataLoader(
        default_max_TO=100,
        default_max_DELTA=8,
        default_max_DR=2,
        default_max_PDS=2,
        profs=pd.DataFrame(profs, columns=pd.Index(range(5 + 2 * len(SEMESTERS)))),
        discs=pd.DataFrame(discs, columns=pd.Index(range(3))),
        classes=pd.DataFrame(classes, columns=pd.Index(range(6))),
        prefs=pd.DataFrame(prefs or [], columns=pd.Index(range(5))),
        eligibility=eligibility,
        semesters=list(SEMESTERS),
    )


def only(problems: tuple[Problem, ...], code: Code) -> Problem:
    matching: list[Problem] = [p for p in problems if p.code is code]
    assert len(matching) == 1, [p.message for p in problems]
    return matching[0]


def test_an_empty_required_cell_points_at_its_own_row() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A"), professor("")],
            discs=[discipline("DA")],
            classes=[klass("DA")],
            eligibility={"A": ["DA"]},
        )

    problem: Problem = only(excinfo.value.problems, Code.S3)

    assert problem.targets == (ErrorTarget(sheet=Sheet.PROFESSORS, line=3),)


def test_a_wrong_column_count_points_at_the_sheet_and_no_row() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        DataLoader(
            default_max_TO=100,
            default_max_DELTA=8,
            default_max_DR=2,
            default_max_PDS=2,
            profs=pd.DataFrame([professor("A")], columns=pd.Index(range(9))),
            # Two columns where the schema wants three
            discs=pd.DataFrame([["Discipline DA", "DA"]], columns=pd.Index(range(2))),
            classes=pd.DataFrame([klass("DA")], columns=pd.Index(range(6))),
            prefs=pd.DataFrame([], columns=pd.Index(range(5))),
            eligibility=pd.DataFrame([[1]], index=pd.Index(["A"]), columns=pd.Index(["DA"])),
            semesters=list(SEMESTERS),
        )

    problem: Problem = only(excinfo.value.problems, Code.S1)

    assert problem.targets == (ErrorTarget(sheet=Sheet.DISCIPLINES),)
    assert "In 'Disciplines'." in problem.message


def test_a_non_binary_eligibility_cell_points_at_the_cell() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        load(
            profs=[professor("A"), professor("B")],
            discs=[discipline("DA"), discipline("DB")],
            classes=[klass("DA")],
            eligibility=pd.DataFrame(
                [[1, 1], [1, 5]],
                index=pd.Index(["A", "B"]),
                columns=pd.Index(["DA", "DB"]),
            ),
        )

    problem: Problem = only(excinfo.value.problems, Code.S7)

    # 'B' is the second row (CSV line 3) and 'DB' the second column, after the
    # alias column
    assert problem.targets == (
        ErrorTarget(
            sheet=Sheet.ELIGIBILITY, line=3, column=3, row_key="B", col_key="DB"
        ),
    )


def test_an_unknown_eligibility_column_points_at_the_header() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        load(
            profs=[professor("A")],
            discs=[discipline("DA")],
            classes=[klass("DA")],
            eligibility=pd.DataFrame(
                [[1, 0]], index=pd.Index(["A"]), columns=pd.Index(["DA", "GHOST"])
            ),
        )

    problem: Problem = only(excinfo.value.problems, Code.S6)

    assert problem.targets == (
        ErrorTarget(sheet=Sheet.ELIGIBILITY, line=1, column=3, col_key="GHOST"),
    )
    assert "In 'Eligibility', CSV line 1, column 3." in problem.message
