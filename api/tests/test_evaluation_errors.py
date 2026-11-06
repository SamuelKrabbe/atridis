"""Que erro o avaliador levanta para cada defeito de uma solução enviada.

Linha ilegível ou repetida é defeito do arquivo, não uma restrição rígida
violada.
"""
from collections.abc import Iterable, Sequence
from typing import Any

import pandas as pd
import pytest

from src.data import Data
from src.model import SolutionEvaluator
from src.utils.exceptions import DataValidationError, ModelInfeasibleError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code
from tests.builders import discipline, klass, make_data, professor


def two_classes_data() -> Data:
    return make_data(
        profs=[professor("A", min_load=(4, 0)), professor("B", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )


def evaluate(rows: Iterable[Sequence[Any]]) -> None:
    solution = pd.DataFrame(list(rows), columns=pd.Index(range(4)))
    SolutionEvaluator(two_classes_data(), ExecutionLogger()).evaluate_solution(solution)


def test_an_unknown_alias_is_a_data_error() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        evaluate([(1, "DA", 1, "A"), (1, "DA", 2, "NOBODY")])

    assert excinfo.value.problems[0].code is Code.A1


def test_a_repeated_class_is_a_data_error() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        evaluate([(1, "DA", 1, "A"), (1, "DA", 1, "B"), (1, "DA", 2, "B")])

    assert Code.A2 in {problem.code for problem in excinfo.value.problems}


def test_a_broken_hard_constraint_is_still_infeasible() -> None:
    with pytest.raises(ModelInfeasibleError) as excinfo:
        evaluate([(1, "DA", 1, "A"), (1, "DA", 2, "A")])

    assert {problem.code for problem in excinfo.value.problems} == {Code.R3}
    assert "rígida" in excinfo.value.user_message
