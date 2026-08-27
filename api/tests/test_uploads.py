"""Tests for read_uploaded_csv, which every endpoint reads its uploads through.

A solution is uploaded by filename, not from one of the five tabs, so the label
it arrives under is not a Sheet id. Building the error target from it
unconditionally turned every unreadable solution into a bare 500.

The four rejections are told apart by what actually reaches pandas: anything
whitespace-only is stopped before the parse, so only content pandas finds no
columns in can raise EmptyDataError. Decoding fails before parsing, which is
why a spreadsheet saved in a local codepage is its own case.
"""
import pandas as pd
import pytest

from src.api_deps import read_uploaded_csv
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


def only_problem(excinfo: pytest.ExceptionInfo[DataValidationError]) -> Problem:
    assert len(excinfo.value.problems) == 1
    return excinfo.value.problems[0]


def test_a_sheet_upload_is_parsed() -> None:
    frame: pd.DataFrame = read_uploaded_csv(b"Nome,CH\nCalculo,4\n", "disciplines")

    assert list(frame.columns) == ["Nome", "CH"]
    assert len(frame) == 1


def test_a_solution_upload_is_parsed_despite_its_label() -> None:
    frame: pd.DataFrame = read_uploaded_csv(
        b"Semestre,Disciplina\n1,DA\n", "Solution 2026.csv"
    )

    assert len(frame) == 1


def test_a_header_with_no_rows_is_left_for_validation_to_judge() -> None:
    frame: pd.DataFrame = read_uploaded_csv(b"Nome,CH\n", "disciplines")

    assert list(frame.columns) == ["Nome", "CH"]
    assert frame.empty


def test_an_empty_sheet_upload_points_at_its_tab() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_uploaded_csv(b"   \n\n", "professors")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.S8
    assert problem.targets == (ErrorTarget(sheet=Sheet.PROFESSORS),)
    assert "is empty" in problem.problem


def test_an_empty_solution_upload_names_the_file_instead_of_a_tab() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_uploaded_csv(b"", "Solution 2026.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert problem.targets == ()
    assert "Solution 2026.csv" in problem.problem


def test_a_solution_upload_of_nothing_but_a_byte_order_mark_is_reported() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_uploaded_csv(b"\xef\xbb\xbf", "comparison_a.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert "no readable columns" in problem.problem
    assert "comparison_a.csv" in problem.problem


def test_a_solution_saved_in_a_local_codepage_is_reported() -> None:
    cp1252: bytes = "Semestre,Disciplina\n1,Programação\n".encode("cp1252")

    with pytest.raises(DataValidationError) as excinfo:
        read_uploaded_csv(cp1252, "solucao.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert "not UTF-8" in problem.problem
    assert "solucao.csv" in problem.problem


def test_a_utf16_solution_is_reported_rather_than_propagated() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_uploaded_csv("Semestre,Disciplina\n1,DA\n".encode("utf-16"), "unicode.csv")

    assert only_problem(excinfo).code is Code.A1


def test_a_utf8_sheet_with_accents_is_parsed() -> None:
    frame: pd.DataFrame = read_uploaded_csv(
        "Nome,Abreviação\nJoão Coração,JOAO\n".encode(), "professors"
    )

    assert list(frame.columns) == ["Nome", "Abreviação"]
    assert frame.iloc[0, 0] == "João Coração"


def test_an_unparseable_solution_upload_is_reported_rather_than_propagated() -> None:
    ragged: bytes = b'a,b\n"unterminated,1\n1,2,3,4\n'

    with pytest.raises(DataValidationError) as excinfo:
        read_uploaded_csv(ragged, "broken.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert "not valid CSV" in problem.problem
