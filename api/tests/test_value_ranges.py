"""Testes das faixas de valores que os domínios do modelo pressupõem.

Valor fora da faixa deve virar um S4 ou um V2-V5 que aponte onde corrigir, não
um crash nem um INFEASIBLE sem explicação dentro do modelo.
"""
from collections.abc import Sequence
from typing import Any

import pytest

from src.config import build_solve_settings
from src.data.constants import Constants
from src.model import PDTFModel
from src.utils.exceptions import DataValidationError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem, Sheet
from tests.builders import discipline, klass, make_data, preference, professor


def problems_of(**kwargs: Any) -> list[Problem]:
    """Monta a instância e devolve os problemas da validação."""
    base: dict[str, Any] = dict(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA")],
        eligibility={"A": ["DA"]},
    )
    base.update(kwargs)
    with pytest.raises(DataValidationError) as excinfo:
        make_data(**base)
    return list(excinfo.value.problems)


def only(problems: Sequence[Problem], code: Code) -> Problem:
    matching: list[Problem] = [problem for problem in problems if problem.code is code]
    assert len(matching) == 1, [problem.message for problem in problems]
    return matching[0]


def test_a_discipline_of_zero_hours_is_rejected_before_the_model() -> None:
    problem: Problem = only(problems_of(discs=[discipline("DA", hours=0)]), Code.S4)

    assert problem.targets[0].sheet is Sheet.DISCIPLINES
    assert problem.targets[0].line == 2
    assert "fora do intervalo" in problem.problem


def test_a_preference_above_the_weight_cap_is_rejected() -> None:
    problem: Problem = only(
        problems_of(prefs=[preference("A", "DA", value=Constants.WEIGHT_MAX + 1)]), Code.S4
    )

    assert problem.targets[0].sheet is Sheet.PREFERENCES
    assert str(Constants.WEIGHT_MAX) in problem.problem


def test_a_preference_at_the_cap_is_accepted() -> None:
    make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=Constants.WEIGHT_MAX)],
        eligibility={"A": ["DA"]},
    )


def test_a_preference_of_zero_states_none_and_is_accepted() -> None:
    make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=0)],
        eligibility={"A": ["DA"]},
    )


def test_an_active_flag_other_than_0_or_1_is_rejected() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), active=(2, 1))]), Code.S4
    )

    assert problem.targets[0].sheet is Sheet.PROFESSORS
    assert f"{Constants.PROF_ACTIVE} 1" in problem.problem


def test_a_fractional_hour_cap_is_rejected_rather_than_truncated() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), max_TO=4.5)]), Code.S4
    )

    assert "não é um número inteiro" in problem.problem


def test_a_fractional_negative_cap_is_reported_once() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), max_TO=-0.5)]), Code.S4
    )

    assert "não é um número inteiro" in problem.problem


def test_a_negative_cap_is_rejected() -> None:
    problem: Problem = only(
        problems_of(profs=[professor("A", min_load=(4, 0), max_DELTA=-1)]), Code.S4
    )

    assert Constants.PROF_MAX_DELTA in problem.problem


def test_a_minimum_load_in_an_inactive_semester_is_rejected() -> None:
    """Sem isso, ATL_min_p jogaria essa carga para o semestre ativo."""
    problem: Problem = only(
        problems_of(
            profs=[professor("A", min_load=(4, 4), active=(1, 0))],
            classes=[klass("DA", semester=1, number=1), klass("DA", semester=1, number=2)],
        ),
        Code.V4,
    )

    assert "inativo" in problem.problem
    assert "semestre 2" in problem.problem
    assert problem.targets[0].sheet is Sheet.PROFESSORS


def test_the_inactive_semester_load_is_not_also_an_annual_shortfall() -> None:
    """ATL_min_p ainda soma esse semestre; o V4 anual repetiria o mesmo
    erro."""
    problems: list[Problem] = problems_of(
        profs=[professor("A", min_load=(4, 4), active=(1, 0))],
        classes=[klass("DA", semester=1, number=1)],
    )

    v4: Problem = only(problems, Code.V4)
    assert "inativo" in v4.problem


@pytest.mark.parametrize("sheet", [Sheet.CLASSES, Sheet.PREFERENCES])
def test_a_semester_outside_the_year_is_rejected(sheet: Sheet) -> None:
    """Sem isso, uma turma do semestre 3 viraria um V3 sem professor."""
    kwargs: dict[str, Any] = (
        {"classes": [klass("DA", semester=3)]} if sheet is Sheet.CLASSES
        else {"prefs": [preference("A", "DA", semester=3)]}
    )
    problem: Problem = only(problems_of(**kwargs), Code.S4)

    assert problem.targets[0].sheet is sheet
    assert "fora do intervalo" in problem.problem


def test_an_infinite_semester_is_a_cell_error_not_a_crash() -> None:
    problems: list[Problem] = problems_of(
        classes=[klass("DA", semester=float("inf"))],
        prefs=[preference("A", "DA", number=float("inf"))],
    )

    assert {problem.code for problem in problems} == {Code.S4}


def imbalance_data(max_DELTA: int) -> Any:
    """A precisa de 12 h no ano, mas só é elegível para 5 h no semestre 1."""
    return make_data(
        profs=[
            professor("A", min_load=(10, 2), max_DELTA=max_DELTA),
            professor("B"),
        ],
        discs=[discipline("D5", hours=5), discipline("DB", hours=4)],
        classes=[klass("D5", semester=1)]
        + [klass("DB", semester=2, number=n) for n in (1, 2, 3, 4)],
        eligibility={"A": ["D5", "DB"], "B": ["DB"]},
    )


def test_a_minimum_that_the_other_semester_can_make_up_passes_V5() -> None:
    """5 h no semestre 1 e 8 h no 2 somam 13 h, com desbalanceamento 3 <= 4."""
    data = imbalance_data(max_DELTA=4)
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    model.solve(build_solve_settings(
        max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=5.0, max_time_obj4=1.0,
        solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    ))

    assert model.solved_successfully


def test_a_minimum_beyond_twice_the_scarce_semester_plus_the_imbalance_fails_V5() -> None:
    """Com desbalanceamento 0, o semestre 2 também para em 5 h: 10 h < 12 h."""
    with pytest.raises(DataValidationError) as excinfo:
        imbalance_data(max_DELTA=0)

    problem: Problem = only(excinfo.value.problems, Code.V5)
    assert "12 h" in problem.problem
    assert "10 h" in problem.problem
    assert "semestre 1" in problem.problem


def test_the_overload_of_a_professor_inactive_all_year_does_not_count_in_V2() -> None:
    problem: Problem = only(
        problems_of(
            profs=[
                professor("A", min_load=(4, 0), max_TO=0),
                professor("Z", active=(0, 0), max_TO=100),
            ],
            classes=[klass("DA", number=1), klass("DA", number=2)],
        ),
        Code.V2,
    )

    assert "4 h de carga horária mínima mais 0 h" in problem.problem
