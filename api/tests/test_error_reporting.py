"""Tests for how a failure is stated and where it points

Every failure is a Problem: a rule code, prose, a fix, and the targets the UI
turns into jump buttons. Two things can go wrong and stay silent. A problem
built without the field its family requires reaches the user as an error they
cannot act on, and a target with the wrong line or column sends them to a cell
where the mistake is not -- neither of which an assertion on the prose catches.
"""
import pandas as pd
import pytest

from src.config import DEFAULTS
from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet
from tests.builders import SEMESTERS, discipline, klass, make_data, professor


def test_an_input_problem_without_a_fix_is_rejected() -> None:
    """An S/V error describes data the user edits, so it must name the edit."""
    with pytest.raises(ValueError, match="must name a fix"):
        Problem(code=Code.S3, problem="A coluna 'Nome' está sem valor.")


def test_an_audit_problem_may_omit_the_fix() -> None:
    """An audit of someone else's solution names no edit to make."""
    problem = Problem(code=Code.R3, problem="Professor 'A': ATL=12, abaixo do mínimo de 16.")

    assert problem.fix is None


def test_an_eligibility_target_must_carry_the_aliases() -> None:
    """The UI grid is keyed by alias; the indices only label the button."""
    with pytest.raises(ValueError, match="col_key"):
        ErrorTarget(sheet=Sheet.ELIGIBILITY, line=4, column=7, row_key="A")

    with pytest.raises(ValueError, match="row_key"):
        ErrorTarget(sheet=Sheet.ELIGIBILITY, line=4)


def test_a_message_states_the_code_the_problem_the_location_and_the_fix() -> None:
    message = Problem(
        code=Code.S3,
        problem="A coluna 'Nome' está sem valor.",
        fix="Preencha a célula ou remova a linha.",
        targets=(ErrorTarget(sheet=Sheet.PROFESSORS, line=7),),
    ).message

    assert message == (
        "[S3 ] A coluna 'Nome' está sem valor. Em 'Professores', linha 7 do CSV. "
        "Preencha a célula ou remova a linha."
    )


def test_several_lines_of_one_sheet_read_as_one_clause() -> None:
    where = Problem(
        code=Code.V3,
        problem="Nenhum professor elegível para a turma.",
        fix="Marque ao menos um professor elegível.",
        targets=(
            ErrorTarget(sheet=Sheet.CLASSES, line=4),
            ErrorTarget(sheet=Sheet.CLASSES, line=7),
        ),
    ).where

    assert where == "Em 'Turmas', linhas 4, 7 do CSV."


def test_sheets_without_a_line_read_as_a_list() -> None:
    where = Problem(
        code=Code.V1,
        problem="A planilha está sem registros.",
        fix="Importe ao menos um registro.",
        targets=(
            ErrorTarget(sheet=Sheet.PROFESSORS),
            ErrorTarget(sheet=Sheet.DISCIPLINES),
        ),
    ).where

    assert where == "Em 'Professores' e 'Disciplinas'."


def test_an_empty_required_cell_points_at_its_own_row() -> None:
    """CSV lines are what the user sees: the header occupies line 1."""
    with pytest.raises(DataValidationError) as excinfo:
        make_data(
            profs=[professor("A"), professor("")],
            discs=[discipline("DA")],
            classes=[klass("DA")],
            eligibility={"A": ["DA"]},
        )

    problem: Problem = next(p for p in excinfo.value.problems if p.code is Code.S3)

    assert problem.targets == (ErrorTarget(sheet=Sheet.PROFESSORS, line=3),)


def test_a_non_binary_eligibility_cell_points_at_the_cell() -> None:
    """The matrix follows the same convention on both axes, aliases included."""
    with pytest.raises(DataValidationError) as excinfo:
        DataLoader(
            default_max_TO=100,
            default_max_DELTA=8,
            default_max_DR=2,
            default_max_PDS=2,
            excluded_categories=DEFAULTS.excluded_categories,
            profs=pd.DataFrame(
                [professor("A"), professor("B")],
                columns=pd.Index(range(6 + 2 * len(SEMESTERS))),
            ),
            discs=pd.DataFrame(
                [discipline("DA"), discipline("DB")], columns=pd.Index(range(3))
            ),
            classes=pd.DataFrame([klass("DA")], columns=pd.Index(range(6))),
            prefs=pd.DataFrame([], columns=pd.Index(range(5))),
            # make_data takes eligibility as ticks, so it cannot state a 5.
            eligibility=pd.DataFrame(
                [[1, 1], [1, 5]],
                index=pd.Index(["A", "B"]),
                columns=pd.Index(["DA", "DB"]),
            ),
            semesters=list(SEMESTERS),
        )

    problem: Problem = next(p for p in excinfo.value.problems if p.code is Code.S7)

    # 'B' is the second row (CSV line 3) and 'DB' the second column, after the
    # alias column.
    assert problem.targets == (
        ErrorTarget(
            sheet=Sheet.ELIGIBILITY, line=3, column=3, row_key="B", col_key="DB"
        ),
    )
