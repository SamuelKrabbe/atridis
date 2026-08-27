"""
Unit tests for the Problem value object.

The message is derived from the structured fields rather than written beside them, so these
tests pin the derivation: a change to the prose that forgets the target, or a target that
never reaches the prose, fails here.
"""
import pytest

from src.utils.exceptions import DataValidationError, ModelInfeasibleError, ModelStateError
from src.utils.problems import Code, ErrorTarget, Family, Problem, Sheet


def test_input_codes_and_audit_codes_are_separated() -> None:
    assert Code.S3.family is Family.INPUT
    assert Code.V4.family is Family.INPUT
    assert Code.A1.family is Family.AUDIT
    assert Code.R10.family is Family.AUDIT
    assert Code.PRE.family is Family.AUDIT


def test_an_input_problem_without_a_fix_is_rejected() -> None:
    """An S/V error describes data the user can edit, so it must name the edit."""
    with pytest.raises(ValueError, match="must name a fix"):
        Problem(code=Code.S3, problem="Column 'Nome' has no value.")


def test_an_audit_problem_may_omit_the_fix() -> None:
    problem = Problem(code=Code.R3, problem="Professor 'A': ATL=12, below the minimum of 16.")

    assert problem.fix is None
    assert problem.message == "[R3 ] Professor 'A': ATL=12, below the minimum of 16."


def test_a_problem_without_a_statement_is_rejected() -> None:
    with pytest.raises(ValueError, match="problem"):
        Problem(code=Code.R3, problem="   ")


def test_an_eligibility_column_target_must_carry_the_discipline_alias() -> None:
    """The UI grid is keyed by alias; the column index only labels the button."""
    with pytest.raises(ValueError, match="col_key"):
        ErrorTarget(sheet=Sheet.ELIGIBILITY, line=4, column=7, row_key="A")


def test_an_eligibility_row_target_must_carry_the_professor_alias() -> None:
    with pytest.raises(ValueError, match="row_key"):
        ErrorTarget(sheet=Sheet.ELIGIBILITY, line=4)


def test_a_header_row_target_needs_no_professor_alias() -> None:
    """CSV line 1 is the header, which no professor occupies."""
    target = ErrorTarget(sheet=Sheet.ELIGIBILITY, line=1, column=5, col_key="DA")

    assert target.row_key is None


def test_the_code_is_padded_so_messages_line_up() -> None:
    padded = Problem(code=Code.S3, problem="Empty.", fix="Fill it.").message
    widest = Problem(code=Code.R10, problem="Over the cap.").message

    assert padded.startswith("[S3 ] ")
    assert widest.startswith("[R10] ")


def test_a_problem_with_no_target_states_no_location() -> None:
    message = Problem(code=Code.A1, problem="Row 4 does not resolve.").message

    assert message == "[A1 ] Row 4 does not resolve."


def test_a_single_row_target_is_stated_as_one_line() -> None:
    message = Problem(
        code=Code.S3,
        problem="Column 'Nome' has no value.",
        fix="Fill the cell or delete the row.",
        targets=(ErrorTarget(sheet=Sheet.PROFESSORS, line=7),),
    ).message

    assert message == (
        "[S3 ] Column 'Nome' has no value. In 'Professors', CSV line 7. "
        "Fill the cell or delete the row."
    )


def test_rows_of_one_sheet_are_collected_into_one_clause() -> None:
    message = Problem(
        code=Code.S5,
        problem="More than one preference row has (Professor='A').",
        fix="Keep one row and remove the others.",
        targets=(
            ErrorTarget(sheet=Sheet.PREFERENCES, line=2),
            ErrorTarget(sheet=Sheet.PREFERENCES, line=3),
        ),
    ).message

    assert "In 'Preferences', CSV lines 2, 3." in message


def test_an_eligibility_cell_states_line_and_column() -> None:
    message = Problem(
        code=Code.S7,
        problem="Cell for professor 'A' and discipline 'DA' holds '5'.",
        fix="Use 1, 0 or an empty cell.",
        targets=(
            ErrorTarget(
                sheet=Sheet.ELIGIBILITY, line=4, column=7, row_key="A", col_key="DA"
            ),
        ),
    ).message

    assert "In 'Eligibility', CSV line 4, column 7." in message


def test_columns_of_the_header_row_are_collected_into_one_clause() -> None:
    message = Problem(
        code=Code.S2,
        problem="Discipline 'DA' has more than one column.",
        fix="Remove the duplicate column.",
        targets=(
            ErrorTarget(sheet=Sheet.ELIGIBILITY, line=1, column=5, col_key="DA"),
            ErrorTarget(sheet=Sheet.ELIGIBILITY, line=1, column=9, col_key="DA"),
        ),
    ).message

    assert "In 'Eligibility', CSV line 1, columns 5, 9." in message


def test_a_sheet_without_a_row_is_named_alone() -> None:
    message = Problem(
        code=Code.S1,
        problem="The sheet has 4 column(s), expected exactly 5.",
        fix="Add or remove columns until the count matches.",
        targets=(ErrorTarget(sheet=Sheet.CLASSES),),
    ).message

    assert "In 'Classes'." in message


def test_two_sheets_without_rows_are_joined_by_and() -> None:
    message = Problem(
        code=Code.V1,
        problem="The system is under-demanded.",
        fix="Lower the minimum semester loads, or offer more classes.",
        targets=(
            ErrorTarget(sheet=Sheet.PROFESSORS),
            ErrorTarget(sheet=Sheet.CLASSES),
        ),
    ).message

    assert "In 'Professors' and 'Classes'." in message


def test_two_sheets_with_rows_are_separated_by_a_semicolon() -> None:
    message = Problem(
        code=Code.V3,
        problem="The class is preassigned to a professor inactive that semester.",
        fix="Fix the preassignment, or mark the professor active.",
        targets=(
            ErrorTarget(sheet=Sheet.CLASSES, line=7),
            ErrorTarget(sheet=Sheet.PROFESSORS, line=3),
        ),
    ).message

    assert "In 'Classes', CSV line 7; 'Professors', CSV line 3." in message


def test_sheets_keep_the_order_they_were_given() -> None:
    """The first target is the row the user should look at first."""
    message = Problem(
        code=Code.V1,
        problem="The system is under-demanded.",
        fix="Offer more classes.",
        targets=(
            ErrorTarget(sheet=Sheet.CLASSES),
            ErrorTarget(sheet=Sheet.PROFESSORS),
        ),
    ).message

    assert "In 'Classes' and 'Professors'." in message


def test_the_sheet_values_are_the_ui_tab_ids() -> None:
    """The UI routes a jump by this value, so it is a contract, not a display name."""
    assert Sheet.PROFESSORS == "professors"
    assert Sheet.ELIGIBILITY == "eligibility"


def test_a_validation_error_reports_the_message_of_every_problem() -> None:
    error = DataValidationError([
        Problem(code=Code.S3, problem="Column 'Nome' has no value.", fix="Fill it."),
        Problem(code=Code.A1, problem="Row 4 does not resolve."),
    ])

    assert error.errors == [
        "[S3 ] Column 'Nome' has no value. Fill it.",
        "[A1 ] Row 4 does not resolve.",
    ]


def test_a_validation_error_still_accepts_a_bare_string() -> None:
    """Prose from a caller with no rule behind it still becomes a problem."""
    error = DataValidationError(["Row 4 unrecognized mapping: 'DZ'"])

    assert error.problems[0].code is Code.GEN
    assert error.problems[0].targets == ()
    # Wrapped, not passed through: a message without a code would be the one exception to the
    # format the whole point of this type is to enforce
    assert error.errors == ["[GEN] Row 4 unrecognized mapping: 'DZ'"]


def test_an_infeasible_error_can_carry_problems() -> None:
    problem = Problem(
        code=Code.R3,
        problem="Professor 'A' cannot reach the minimum annual load.",
        targets=(ErrorTarget(sheet=Sheet.PROFESSORS, line=3),),
    )
    error = ModelInfeasibleError("The model is infeasible.", problems=[problem])

    assert error.problems == (problem,)
    assert str(error) == "[MODEL INFEASIBLE] The model is infeasible."


def test_an_error_carries_no_problems_by_default() -> None:
    assert ModelStateError("The solver was never built.").problems == ()
