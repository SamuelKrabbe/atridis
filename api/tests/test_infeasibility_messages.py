"""Testes da mensagem de uma otimização INFEASIBLE.

Cobrem o tipo de conflito e, para cada limite acusado, a edição que o corrige.
"""
import pytest
from ortools.sat.python.cp_model import FEASIBLE, INFEASIBLE, UNKNOWN, LinearExpr

from src.config import build_solve_settings
from src.model import PDTFModel
from src.model.model import Stage
from src.utils.exceptions import ModelInfeasibleError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem
from tests.builders import discipline, klass, make_data, professor


def conflicting_model() -> PDTFModel:
    """A precisa das duas turmas de DA para o mínimo, mas só repete DA uma vez.

    Passa em V1-V5; só R3 e R7 de A entram em conflito.
    """
    profs = [
        professor("A", min_load=(8, 0), max_DR=1),
        professor("B", min_load=(0, 0)),
    ]
    discs = [discipline("DA", hours=4), discipline("DB", hours=4)]
    classes = [
        klass("DA", semester=1, number=1),
        klass("DA", semester=1, number=2),
        klass("DB", semester=1, number=1),
    ]
    data = make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        eligibility={"A": ["DA"], "B": ["DA", "DB"]},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    return model


def stage(key: str, label: str) -> Stage:
    return Stage(
        key=key, label=label, scale=1, sense="max",
        expr=lambda: LinearExpr.constant(0), budget=1.0, bound=None,
    )


def test_the_diagnosis_blames_the_clashing_bounds() -> None:
    diagnosis, problems = conflicting_model()._diagnose_infeasibility()

    assert diagnosis == INFEASIBLE
    assert {problem.code for problem in problems} == {Code.R3, Code.R7}


def test_every_blamed_bound_names_the_edit_that_relaxes_it() -> None:
    _, problems = conflicting_model()._diagnose_infeasibility()
    fixes: dict[Code, str] = {problem.code: problem.fix or "" for problem in problems}

    assert "CH mínima semestre" in fixes[Code.R3]
    assert "Repetição ano máxima" in fixes[Code.R7]


def test_a_failed_solve_names_the_stage_and_asks_to_relax_a_bound() -> None:
    model = conflicting_model()

    with pytest.raises(ModelInfeasibleError) as caught:
        model.solve(build_solve_settings(
            max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=1.0, max_time_obj4=1.0,
            solver_debug_mode=False,
            relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
            no_time_limit=False,
        ))

    assert "etapa 1 (Satisfação global)" in caught.value.user_message
    assert "relaxe ao menos um deles" in caught.value.user_message
    assert all(problem.fix for problem in caught.value.problems)


def test_bounds_that_hold_on_their_own_point_at_the_relaxation_factors() -> None:
    message: str = PDTFModel._infeasible_message(
        stage("3", "Fragmentação global"), FEASIBLE, []
    )

    assert "etapa 3 (Fragmentação global)" in message
    assert "fator de relaxação" in message


def test_a_diagnosis_out_of_time_lists_what_to_check() -> None:
    message: str = PDTFModel._infeasible_message(
        stage("1", "Satisfação global"), UNKNOWN, []
    )

    assert "carga horária mínima" in message
    assert "Limites das restrições" in message


def test_a_found_core_reads_differently_from_an_empty_one() -> None:
    blamed: list[Problem] = [Problem(code=Code.R3, problem="x", fix="y")]
    found: str = PDTFModel._infeasible_message(stage("1", "S"), INFEASIBLE, blamed)
    empty: str = PDTFModel._infeasible_message(stage("1", "S"), INFEASIBLE, [])

    assert found != empty
    assert "Limites das restrições" in empty


def test_an_imbalance_beyond_one_disciplines_hours_is_still_blamed_on_R5() -> None:
    """Três turmas de DA num semestre levam Δ a 12, acima das 4 horas de DA.

    Se Δ fosse limitado pelas horas da disciplina, e não das turmas, o próprio
    diagnóstico ficaria inviável, sem limite a acusar.
    """
    # Sem carga mínima, A passa em V5; R1 é que o obriga a assumir as três.
    # B só existe para P_otm não ficar vazio.
    data = make_data(
        profs=[
            professor("A", min_load=(0, 0), max_DELTA=0, max_DR=3),
            professor("B", min_load=(4, 0)),
        ],
        discs=[discipline("DA", hours=4), discipline("DB", hours=4)],
        classes=[klass("DA", semester=1, number=n) for n in (1, 2, 3)]
        + [klass("DB", semester=1)],
        eligibility={"A": ["DA"], "B": ["DB"]},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()

    diagnosis, problems = model._diagnose_infeasibility()

    assert diagnosis == INFEASIBLE
    assert [problem.code for problem in problems] == [Code.R5]
