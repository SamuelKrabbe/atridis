"""Tests for the CSV parsers every endpoint reads its uploads through

A sheet comes from one of the five tabs and its problems point there; a
solution is uploaded by filename, which is user input, so it never becomes a
target, however it is named.

The four rejections are told apart by what actually reaches pandas: anything
whitespace-only is stopped before the parse, so only content pandas finds no
columns in can raise EmptyDataError. Decoding fails before parsing, which is
why a spreadsheet saved in a local codepage is its own case.
"""
import asyncio
import io

import pandas as pd
import pytest
from fastapi import HTTPException
from starlette.datastructures import UploadFile

from src.api_deps import MAX_UPLOAD_BYTES, read_sheet_csv, read_solution_csv, read_upload
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


def only_problem(excinfo: pytest.ExceptionInfo[DataValidationError]) -> Problem:
    assert len(excinfo.value.problems) == 1
    return excinfo.value.problems[0]


def test_a_sheet_upload_is_parsed() -> None:
    frame: pd.DataFrame = read_sheet_csv(b"Nome,CH\nCalculo,4\n", Sheet.DISCIPLINES)

    assert list(frame.columns) == ["Nome", "CH"]
    assert len(frame) == 1


def test_a_solution_upload_is_parsed_despite_its_label() -> None:
    frame: pd.DataFrame = read_solution_csv(
        b"Semestre,Disciplina\n1,DA\n", "Solution 2026.csv"
    )

    assert len(frame) == 1


def test_a_header_with_no_rows_is_left_for_validation_to_judge() -> None:
    frame: pd.DataFrame = read_sheet_csv(b"Nome,CH\n", Sheet.DISCIPLINES)

    assert list(frame.columns) == ["Nome", "CH"]
    assert frame.empty


def test_an_empty_sheet_upload_points_at_its_tab() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_sheet_csv(b"   \n\n", Sheet.PROFESSORS)

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.S8
    assert problem.targets == (ErrorTarget(sheet=Sheet.PROFESSORS),)
    assert "está vazio" in problem.problem


def test_an_empty_solution_upload_names_the_file_instead_of_a_tab() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_solution_csv(b"", "Solution 2026.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert problem.targets == ()
    assert "Solution 2026.csv" in problem.problem


def test_a_solution_upload_of_nothing_but_a_byte_order_mark_is_reported() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        read_solution_csv(b"\xef\xbb\xbf", "comparison_a.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert "não tem colunas legíveis" in problem.problem
    assert "comparison_a.csv" in problem.problem


def test_a_solution_saved_in_a_local_codepage_is_reported() -> None:
    cp1252: bytes = "Semestre,Disciplina\n1,Programação\n".encode("cp1252")

    with pytest.raises(DataValidationError) as excinfo:
        read_solution_csv(cp1252, "solucao.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert "não está em texto UTF-8" in problem.problem
    assert "solucao.csv" in problem.problem


def test_a_utf8_sheet_with_accents_is_parsed() -> None:
    frame: pd.DataFrame = read_sheet_csv(
        "Nome,Abreviação\nJoão Coração,JOAO\n".encode(), Sheet.PROFESSORS
    )

    assert list(frame.columns) == ["Nome", "Abreviação"]
    assert frame.iloc[0, 0] == "João Coração"


def test_an_unparseable_solution_upload_is_reported_rather_than_propagated() -> None:
    ragged: bytes = b'a,b\n"unterminated,1\n1,2,3,4\n'

    with pytest.raises(DataValidationError) as excinfo:
        read_solution_csv(ragged, "broken.csv")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert "não é um CSV válido" in problem.problem
    # pandas' own text names tokenizer internals, in English.
    assert "Error tokenizing" not in problem.problem
    assert "Expected" not in problem.problem


def test_a_solution_named_after_a_sheet_is_still_a_solution() -> None:
    """The filename is user input: "professors" is not the Professors tab."""
    with pytest.raises(DataValidationError) as excinfo:
        read_solution_csv(b'a,"b\n', "professors")

    problem: Problem = only_problem(excinfo)
    assert problem.code is Code.A1
    assert problem.targets == ()
    assert "'professors'" in problem.problem


def test_an_oversized_upload_is_refused_before_it_is_read() -> None:
    class Unreadable(UploadFile):
        async def read(self, size: int = -1) -> bytes:
            raise AssertionError("the upload was read")

    too_big = Unreadable(io.BytesIO(b""), size=MAX_UPLOAD_BYTES + 1, filename="turmas.csv")

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(read_upload(too_big, "A planilha 'Turmas'"))

    assert excinfo.value.status_code == 413
    assert "A planilha 'Turmas' tem mais de 10 MB" in str(excinfo.value.detail)
