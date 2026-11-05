"""Testes de V3: toda turma precisa de um professor com W_cp > 0.

Turma pré-atribuída a professor inativo no semestre também zera a coluna de
W_cp, mas V3 deve reportá-la uma só vez, como erro de pré-atribuição. O erro
genérico mandaria o usuário à matriz de elegibilidade, onde o erro não está.
"""
import pytest

from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, Problem, Sheet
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

    problems: tuple[Problem, ...] = excinfo.value.problems
    assert any(p.code is Code.V3 for p in problems)
    assert any(
        "não tem nenhum professor com peso de atribuição maior que zero" in p.problem
        for p in problems
    )


def test_preassignment_to_an_inactive_professor_is_reported_as_such() -> None:
    with pytest.raises(DataValidationError) as excinfo:
        build(active=(0, 1), preassigned="A")

    v3: list[Problem] = [p for p in excinfo.value.problems if p.code is Code.V3]

    assert len(v3) == 1
    assert (
        "está pré-atribuída ao professor 'A', que está marcado como inativo no semestre 1"
        in v3[0].problem
    )
    assert "peso de atribuição" not in v3[0].problem
    # O erro pode estar em qualquer uma: no nome pré-atribuído ou na flag de
    # semestre ativo.
    assert [t.sheet for t in v3[0].targets] == [Sheet.CLASSES, Sheet.PROFESSORS]
    assert [t.line for t in v3[0].targets] == [2, 2]


def test_v3_targets_the_csv_line_of_every_unassignable_class() -> None:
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

    lines: list[int | None] = [
        target.line
        for problem in excinfo.value.problems
        if problem.code is Code.V3
        for target in problem.targets
        if target.sheet is Sheet.CLASSES
    ]

    assert lines == [2, 3]
