"""Testes do SolveControl: progresso que o modelo publica e comandos que
recebe.

Controles roteirizados, em vez de Redis, são o único jeito de tornar o Skip
determinístico.
"""
import threading
import time
from typing import Any

import pytest

from src.config import build_solve_settings
from src.model import PDTFModel, SolutionReporter
from src.model.control import SolveControl, StagePlan, StageValues
from src.utils.exceptions import ModelStateError, SolverTimeLimitError
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, preference, professor


def build_model() -> PDTFModel:
    """Instância de quatro professores que resolve em bem menos de um
    segundo."""
    profs = [professor(alias, min_load=(4, 4)) for alias in ("A", "B", "C", "D")]
    discs = [discipline(alias, hours=4) for alias in ("DA", "DB", "DC", "DD")]
    classes = [
        klass(disc, semester=semester, number=1)
        for disc in ("DA", "DB", "DC", "DD")
        for semester in (1, 2)
    ]
    prefs = [
        preference(prof, disc, semester=semester, value=value)
        for prof, disc, value in (
            ("A", "DA", 5), ("B", "DB", 5), ("C", "DC", 5), ("D", "DD", 5),
            ("A", "DB", 3), ("B", "DC", 3), ("C", "DD", 3), ("D", "DA", 3),
        )
        for semester in (1, 2)
    ]
    data = make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        prefs=prefs,
        eligibility={alias: ["DA", "DB", "DC", "DD"] for alias in ("A", "B", "C", "D")},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    return model


class RecordingControl:
    """Registra todo callback e nunca envia comando."""

    def __init__(self) -> None:
        self.events: list[tuple[str, Any]] = []
        self.total_budget: float = 0.0
        self.plan: list[StagePlan] = []
        self.ended_at: list[float] = []
        self.values: list[tuple[str, StageValues]] = []
        # solution_found não recebe a chave da etapa; vem de stage_started.
        self.running_key: str = ""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        self.total_budget = total_budget
        self.plan = stages
        self.events.append(("run_started", len(stages)))

    def stage_started(self, index: int, key: str) -> None:
        self.events.append(("stage_started", key))
        self.running_key = key

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        self.events.append(("stage_finished", key))
        self.ended_at.append(elapsed)

    def solution_found(self, count: int, values: StageValues) -> None:
        self.events.append(("solution_found", count))
        self.values.append((self.running_key, values))

    def stage_values(self, key: str, values: StageValues) -> None:
        self.values.append((key, values))

    def heartbeat(self, elapsed: float) -> None:
        self.events.append(("heartbeat", elapsed))

    def command(self) -> str | None:
        return None

    def pause(self, assignment: list[tuple[int, int]] | None) -> None:
        raise AssertionError("no test control asks for a pause")


def solve(
    model: PDTFModel, control: SolveControl | None = None, *, no_time_limit: bool = False
) -> None:
    settings = build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=no_time_limit,
    )
    model.solve(settings, control=control)


def test_a_solve_without_a_control_is_unchanged() -> None:
    model = build_model()
    solve(model)

    assert model.solved_successfully
    assert set(model.stage_statuses) == {"1", "2", "3", "4"}


def test_the_control_is_told_the_plan_before_the_first_stage() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    assert control.events[0] == ("run_started", 4)
    assert control.total_budget == 20.0
    assert [stage.key for stage in control.plan] == ["1", "2", "3", "4"]
    assert [stage.label for stage in control.plan][0] == "Satisfação global"
    assert [stage.label for stage in control.plan][-1] == "Equilíbrio da fragmentação"


def test_every_stage_reports_its_start_and_its_finish() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    started = [key for name, key in control.events if name == "stage_started"]
    finished = [key for name, key in control.events if name == "stage_finished"]
    assert started == ["1", "2", "3", "4"]
    assert finished == ["1", "2", "3", "4"]
    # A faixa de cada etapa na barra começa onde a anterior terminou, então
    # estes valores precisam crescer.
    assert control.ended_at == sorted(control.ended_at)


def test_incumbents_are_reported_as_they_are_found() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control)

    counts = [count for name, count in control.events if name == "solution_found"]
    assert counts, "the solver found no solution to report"
    # A contagem é por etapa: sobe de um em um e volta a 1 na seguinte. Ela
    # habilita o Skip, que vale só para a etapa atual.
    assert counts[0] == 1
    for previous, current in zip(counts, counts[1:]):
        assert current in (1, previous + 1)


class ScriptedControl(RecordingControl):
    """Envia um comando uma única vez, a partir de uma etapa escolhida.

    A instância resolve em milissegundos, rápido demais para acertar uma busca
    em andamento; comandar no início da etapa é determinístico e passa pelos
    mesmos ramos.

    Args:
        command: "SKIP" ou "ABORT".
        from_stage: Índice da etapa em que o comando chega. Com 0 nada foi
            resolvido ainda, então não há solução a manter.
    """

    def __init__(self, command: str, *, from_stage: int) -> None:
        super().__init__()
        self._command = command
        self._from_stage = from_stage
        self._stage_index = 0
        self.issued = False

    def stage_started(self, index: int, key: str) -> None:
        super().stage_started(index, key)
        self._stage_index = index

    def command(self) -> str | None:
        if self.issued or self._stage_index < self._from_stage:
            return None
        self.issued = True
        return self._command


def test_an_abort_keeps_the_solution_so_far_and_skips_the_rest() -> None:
    model = build_model()
    solve(model, ScriptedControl("ABORT", from_stage=2))

    assert model.final_status == "ABORTED"
    assert model.solved_successfully, "an aborted run must still report its solution"
    assert model.stage_statuses["1"] in ("OPTIMAL", "FEASIBLE")
    assert model.stage_statuses["3"] == "SKIPPED"
    assert model.stage_statuses["4"] == "SKIPPED"
    # O Reporter recusa montar tabelas para um modelo sem solução.
    assert SolutionReporter(model).reports()["global_results"]


def test_an_abort_before_anything_is_solved_is_a_model_state_error() -> None:
    model = build_model()
    with pytest.raises(ModelStateError):
        solve(model, ScriptedControl("ABORT", from_stage=0))


def test_a_failed_stage_logs_english_and_tells_the_user_in_portuguese() -> None:
    model = build_model()
    with pytest.raises(ModelStateError) as excinfo:
        solve(model, ScriptedControl("ABORT", from_stage=0))

    assert str(excinfo.value).startswith("[MODEL ERROR] Run aborted")
    assert excinfo.value.user_message.startswith("A execução foi interrompida")
    assert any("Run aborted" in line for line in model.logger.lines())


def test_a_skip_leaves_that_objective_and_runs_the_next_one() -> None:
    model = build_model()
    solve(model, ScriptedControl("SKIP", from_stage=1))

    assert model.solved_successfully
    assert model.final_status != "ABORTED"
    assert set(model.stage_statuses) == {"1", "2", "3", "4"}
    assert model.stage_statuses["2"] == "SKIPPED"
    assert model.stage_statuses["3"] in ("OPTIMAL", "FEASIBLE")


def test_a_run_without_a_time_limit_spends_no_budget_and_announces_none() -> None:
    model = build_model()
    control = RecordingControl()
    solve(model, control, no_time_limit=True)

    assert model.solved_successfully
    # 0 indica à barra de progresso que não há limite de tempo.
    assert control.total_budget == 0.0
    for key in ("1", "2", "3", "4"):
        assert model.metrics[f"max_time_obj_{key}"] == PDTFModel.NO_LIMIT_LABEL
        assert model.stage_statuses[key] == "OPTIMAL"


def test_an_abort_still_ends_a_run_without_a_time_limit() -> None:
    model = build_model()
    solve(model, ScriptedControl("ABORT", from_stage=2), no_time_limit=True)

    assert model.final_status == "ABORTED"
    assert model.stage_statuses["3"] == "SKIPPED"


def test_a_skip_before_anything_is_solved_is_a_timeout() -> None:
    model = build_model()
    with pytest.raises(SolverTimeLimitError) as excinfo:
        solve(model, ScriptedControl("SKIP", from_stage=0))

    assert "skipped" in str(excinfo.value).lower()


class FailingControl(RecordingControl):
    """Falha na primeira consulta durante a busca, como faria um Redis fora do
    ar.

    A primeira solução segura o worker por um segundo; sem isso a instância
    resolveria antes da consulta falhar.
    """

    HOLD_SECONDS: float = 1.0

    def __init__(self) -> None:
        super().__init__()
        self.held: bool = False
        self.polls: int = 0

    def solution_found(self, count: int, values: StageValues) -> None:
        super().solution_found(count, values)
        if not self.held:
            self.held = True
            time.sleep(self.HOLD_SECONDS)

    def command(self) -> str | None:
        # A primeira chamada verifica comando pendente, antes do worker.
        self.polls += 1
        if self.polls > 1:
            raise ConnectionError("redis down")
        return None


def test_a_control_that_raises_does_not_leave_the_search_running() -> None:
    """A thread do worker termina com a etapa, não quando o tempo acaba."""
    model = build_model()
    before: set[str] = {thread.name for thread in threading.enumerate()}

    with pytest.raises(ConnectionError):
        solve(model, FailingControl(), no_time_limit=True)

    orphans: list[threading.Thread] = [
        thread for thread in threading.enumerate()
        if thread.name not in before and thread.is_alive()
    ]
    assert orphans == []
