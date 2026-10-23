"""Tests for what /compare and compare_solutions report about a bad file

A solution that breaks a rule is one row of the comparison, not the end of
it, and the row has to say why. A bug in the evaluator is not a bad file and
must not be filed under FAILED either.
"""
import asyncio
import io
from collections.abc import Iterable, Sequence
from typing import Any

import pandas as pd
import pytest
from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile

import app as api
from src.data import Data
from src.model import SolutionEvaluator
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, professor


def solution(rows: Iterable[Sequence[Any]]) -> pd.DataFrame:
    """Semestre, Disciplina, Turma, Professor atribuído, read by position"""
    return pd.DataFrame(list(rows), columns=pd.Index(range(4)))


def two_classes_data() -> Data:
    return make_data(
        profs=[professor("A", min_load=(4, 0)), professor("B", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )


def test_a_failed_solution_carries_its_reason() -> None:
    evaluator = SolutionEvaluator(two_classes_data(), ExecutionLogger())

    table: pd.DataFrame = evaluator.compare_solutions({
        "good": solution([(1, "DA", 1, "A"), (1, "DA", 2, "B")]),
        "bad": solution([(1, "DA", 1, "A"), (1, "DA", 2, "NOBODY")]),
    })["global_comparison"].set_index("Solução")

    assert table.loc["good", "Status"] == "EVALUATED"
    assert pd.isna(table.loc["good", "Motivo"])
    assert table.loc["bad", "Status"] == "FAILED"
    # The row is all the user sees of that file, so it quotes the first problem.
    assert "rígida" in table.loc["bad", "Motivo"]
    assert "'NOBODY'" in table.loc["bad", "Motivo"]


def test_an_evaluator_bug_is_not_blamed_on_the_file(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    evaluator = SolutionEvaluator(two_classes_data(), ExecutionLogger())

    def broken(df: pd.DataFrame) -> dict[str, Any]:
        raise RuntimeError("not the file's fault")

    monkeypatch.setattr(evaluator, "evaluate_solution", broken)

    with pytest.raises(RuntimeError):
        evaluator.compare_solutions({
            "one": solution([(1, "DA", 1, "A")]),
            "two": solution([(1, "DA", 1, "B")]),
        })


def upload(filename: str, rows: bytes = b"1,DA,1,A\n") -> UploadFile:
    return UploadFile(
        io.BytesIO(b"Semestre,Disciplina,Turma,Professor\n" + rows), filename=filename
    )


def test_a_comparison_with_blanks_still_encodes_as_json() -> None:
    """A FAILED row has no metrics; pandas holds that as NaN, JSON cannot."""
    payload: dict[str, Any] = asyncio.run(api.compare(
        data=two_classes_data(),
        solutions=[
            upload("good.csv", b"1,DA,1,A\n1,DA,2,B\n"),
            upload("bad.csv", b"1,DA,1,A\n1,DA,2,NOBODY\n"),
        ],
    ))

    JSONResponse(jsonable_encoder(payload)).body

    rows = {row["Solução"]: row for row in payload["global_comparison"]}
    assert rows["good"]["Motivo"] is None
    assert rows["bad"]["Satisfação global (Obj 1)"] is None
    assert rows["bad"]["Motivo"]


def test_two_solutions_that_differ_only_in_extension_are_refused() -> None:
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(api.compare(
            data=two_classes_data(),
            solutions=[upload("plano.csv"), upload("plano.txt")],
        ))

    assert excinfo.value.status_code == 400
    assert "'plano'" in str(excinfo.value.detail)


def test_a_rejected_parameter_is_reported_in_portuguese_by_name() -> None:
    exc = RequestValidationError([
        {"loc": ("query", "max_time_obj1"), "msg": "Input should be greater than 0"},
        {"loc": ("query", "max_time_obj1"), "msg": "Input should be a finite number"},
        {"loc": ("query", "relax_obj2"), "msg": "Input should be less than or equal to 1"},
    ])
    request = Request({"type": "http", "method": "POST", "path": "/solve", "headers": []})

    response = asyncio.run(api.request_validation_error_handler(request, exc))

    assert response.status_code == 422
    body: str = bytes(response.body).decode()
    assert "max_time_obj1, relax_obj2" in body
    assert "greater than" not in body
