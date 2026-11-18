"""Testes do que passa de uma etapa às seguintes: tempo, limite e solução.

Uma etapa sem solução própria é simulada trocando _run_stage: a instância
resolve rápido demais para o tempo acabar antes da primeira solução.
"""
from collections.abc import Callable
from typing import Any

import pytest
from ortools.sat.python.cp_model import INFEASIBLE, UNKNOWN, CpModel, CpSolverStatus

from src.config import SolveSettings, build_solve_settings
from src.model import PDTFModel, SolutionReporter
from src.model.control import SolveControl
from src.model.model import Stage
from src.utils.exceptions import ModelInfeasibleError, ModelStateError, SolverTimeLimitError
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, preference, professor


def unbuilt_model() -> PDTFModel:
    profs = [professor(alias, min_load=(4, 4)) for alias in ("A", "B", "C")]
    discs = [discipline(alias, hours=4) for alias in ("DA", "DB", "DC")]
    classes = [
        klass(disc, semester=semester)
        for disc in ("DA", "DB", "DC")
        for semester in (1, 2)
    ]
    prefs = [
        preference(prof, disc, semester=semester, value=5)
        for prof, disc in (("A", "DA"), ("B", "DB"), ("C", "DC"), ("A", "DB"))
        for semester in (1, 2)
    ]
    data = make_data(
        profs=profs, discs=discs, classes=classes, prefs=prefs,
        eligibility={alias: ["DA", "DB", "DC"] for alias in ("A", "B", "C")},
    )
    return PDTFModel(data, ExecutionLogger())


def built_model() -> PDTFModel:
    model = unbuilt_model()
    model.build()
    return model


def settings(
    relax_obj1: float = 1.0, relax_obj2: float = 1.0, relax_obj3: int = 0
) -> SolveSettings:
    return build_solve_settings(
        max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=5.0, max_time_obj4=1.0,
        solver_debug_mode=False,
        relax_obj1=relax_obj1, relax_obj2=relax_obj2, relax_obj3=relax_obj3,
    )


def without_a_solution(
    model: PDTFModel, stage_key: str, status: CpSolverStatus, command: str | None
) -> None:
    """Faz a etapa `stage_key` terminar com `status` e sem solução própria.

    Resolver um modelo vazio apaga a resposta do solver, como um UNKNOWN real.
    """
    original: Callable[..., Any] = model._run_stage

    def run_stage(
        control: SolveControl, stage: Stage, stage_time: float
    ) -> tuple[CpSolverStatus | None, int, str | None]:
        if stage.key != stage_key:
            return original(control, stage, stage_time)
        model.solver.solve(CpModel())
        return status, 0, command

    model._run_stage = run_stage  # type: ignore[method-assign]


def test_the_first_stage_gets_its_share_of_the_whole_budget() -> None:
    assert PDTFModel._stage_time_budget([150.0, 30.0, 150.0, 30.0], 360.0) == 150.0


def test_leftover_time_is_shared_in_proportion_to_the_configured_budgets() -> None:
    """A etapa 1 usou 50 dos seus 150 s: sobram 310 s para 30 + 150 + 30."""
    budget: float = PDTFModel._stage_time_budget([30.0, 150.0, 30.0], 310.0)

    assert budget == pytest.approx(310.0 * 30.0 / 210.0)


def test_a_stage_never_gets_less_than_one_second() -> None:
    assert PDTFModel._stage_time_budget([30.0, 30.0], 0.0) == 1.0
    assert PDTFModel._stage_time_budget([30.0, 30.0], -5.0) == 1.0
    assert PDTFModel._stage_time_budget([0.0, 0.0], 100.0) == 1.0


def bound_domain(stage: Stage, value: int) -> list[int]:
    """Lê o domínio da restrição que a etapa impõe às seguintes para `value`."""
    assert stage.bound is not None
    return list(stage.bound(stage.expr(), value).proto.linear.domain)


def test_the_satisfaction_stages_keep_a_fraction_of_their_value() -> None:
    model = built_model()
    stages: list[Stage] = model._build_stages(settings(relax_obj1=0.9, relax_obj2=0.75))

    assert bound_domain(stages[0], 1000)[0] == 900
    assert bound_domain(stages[1], 1000)[0] == 750


def test_the_fragmentation_stage_adds_whole_disciplines() -> None:
    model = built_model()
    stages: list[Stage] = model._build_stages(settings(relax_obj3=2))

    assert bound_domain(stages[2], 10)[-1] == 12
    assert stages[3].bound is None


def test_a_solve_before_build_is_a_model_state_error() -> None:
    with pytest.raises(ModelStateError) as excinfo:
        unbuilt_model().solve(settings())

    assert "montado" in excinfo.value.user_message


@pytest.mark.parametrize("command", [None, "SKIP"])
def test_a_later_stage_without_a_solution_is_skipped_and_the_run_goes_on(
    command: str | None,
) -> None:
    model = built_model()
    without_a_solution(model, "2", UNKNOWN, command)
    model.solve(settings())

    assert model.solved_successfully
    assert model.stage_statuses["2"] == "SKIPPED"
    assert model.stage_statuses["3"] in ("OPTIMAL", "FEASIBLE")
    assert model.stage_statuses["4"] in ("OPTIMAL", "FEASIBLE")
    assert model.final_status == "FEASIBLE"
    assert SolutionReporter(model).reports()["global_results"]


def test_the_last_stage_without_a_solution_keeps_the_previous_one() -> None:
    """Sem recuperar a solução, solver.value() leria lixo da resposta vazia."""
    model = built_model()
    without_a_solution(model, "4", UNKNOWN, None)
    model.solve(settings())

    assert model.stage_statuses["4"] == "SKIPPED"
    for key in ("1", "2", "3"):
        assert model.metrics[f"result_obj_{key}"] == model.metrics[f"stage_result_obj_{key}"]
    assignment = SolutionReporter(model).get_assignments_df()
    assert len(assignment) == len(model.data.classes)


def test_an_abort_during_a_later_stage_keeps_the_previous_solution() -> None:
    model = built_model()
    without_a_solution(model, "2", UNKNOWN, "ABORT")
    model.solve(settings())

    assert model.final_status == "ABORTED"
    assert model.solved_successfully
    assert [model.stage_statuses[key] for key in ("2", "3", "4")] == ["SKIPPED"] * 3
    assert model.metrics["result_obj_1"] == model.metrics["stage_result_obj_1"]


def test_the_first_stage_without_a_solution_still_fails() -> None:
    model = built_model()
    without_a_solution(model, "1", UNKNOWN, None)

    with pytest.raises(SolverTimeLimitError):
        model.solve(settings())


def test_infeasibility_is_diagnosed_even_with_a_command_pending() -> None:
    model = built_model()
    without_a_solution(model, "2", INFEASIBLE, "ABORT")

    with pytest.raises(ModelInfeasibleError):
        model.solve(settings())

