"""Testes de pausar e continuar uma execução.

Os do modelo usam controles roteirizados. Os da API rodam a otimização num
processo de verdade, sobre data/default com tempo de sobra, para que a busca
ainda esteja em andamento quando a pausa chega.
"""
import contextlib
import json
import os
import signal
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import HTTPException

import app as api
from src.config import DEFAULTS, build_solve_settings
from src.data import Data
from src.data.loader import DataLoader
from src.model import PDTFModel
from src.model.control import StageValues
from src.solve_process import SolveProcess
from src.solve_progress import (
    control_key,
    job_key,
    pause_key,
    progress_key,
    renew_watch,
    watch_key,
)
from src.utils.exceptions import SolverTimeLimitError
from src.utils.logger import ExecutionLogger
from tests.test_solve_queue import ScanningStubRedis, wait_for
from tests.test_solver_control import RecordingControl, build_model

DEFAULT_DIR: Path = Path(__file__).resolve().parent.parent / "data" / "default"

LONG_SETTINGS = build_solve_settings(
    max_time_obj1=120.0, max_time_obj2=120.0, max_time_obj3=120.0, max_time_obj4=120.0,
    solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    no_time_limit=False,
)


class PausingControl(RecordingControl):
    """Pede uma pausa na consulta de número `at_poll` e a segura por `hold`."""

    def __init__(self, at_poll: int, hold: float) -> None:
        super().__init__()
        self.at_poll: int = at_poll
        self.hold: float = hold
        self.polls: int = 0
        self.handed: list[list[tuple[int, int]] | None] = []

    def command(self) -> str | None:
        self.polls += 1
        return "PAUSE" if self.polls == self.at_poll else None

    def pause(self, assignment: list[tuple[int, int]] | None) -> None:
        self.handed.append(assignment)
        time.sleep(self.hold)


class HoldingControl(PausingControl):
    """Segura a primeira solução, para a pausa cair no meio da busca."""

    def solution_found(self, count: int, values: StageValues) -> None:
        super().solution_found(count, values)
        if count == 1 and not self.handed:
            time.sleep(0.6)


def quick_solve(model: PDTFModel, control: RecordingControl) -> None:
    model.solve(build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    ), control=control)


def test_a_pause_during_the_search_hands_over_a_complete_assignment() -> None:
    model = build_model()
    control = HoldingControl(at_poll=3, hold=0.1)

    quick_solve(model, control)

    assert len(control.handed) == 1
    handed = control.handed[0]
    assert handed is not None
    assert sorted(class_id for class_id, _ in handed) == sorted(model.data.classes.index)


def test_time_spent_paused_counts_in_no_budget_or_report() -> None:
    model = build_model()
    control = HoldingControl(at_poll=3, hold=1.5)

    started: float = time.perf_counter()
    quick_solve(model, control)
    # O tempo ativo cabe no de parede menos a pausa. A folga cobre o
    # arredondamento e o relógio do CP-SAT, e é bem menor que a pausa.
    active: float = time.perf_counter() - started - control.hold + 0.5

    assert model.paused_time >= control.hold
    assert model.metrics["total_execution_time"] <= active
    assert sum(model.metrics[f"time_obj_{key}"] for key in "1234") <= active
    assert model.solver_total_time <= active
    assert all(elapsed <= active for elapsed in control.ended_at)


def test_a_pause_before_the_first_solution_hands_over_none() -> None:
    model = build_model()
    control = PausingControl(at_poll=1, hold=0.0)

    quick_solve(model, control)

    assert control.handed == [None]
    assert model.final_status == "OPTIMAL"


def test_a_stage_stops_at_its_own_budget_without_the_solver_time_limit() -> None:
    loader = DataLoader.from_csvs(
        data_dir=DEFAULT_DIR,
        default_max_TO=DEFAULTS.max_TO,
        default_max_DELTA=DEFAULTS.max_DELTA,
        default_max_DR=DEFAULTS.max_DR,
        default_max_PDS=DEFAULTS.max_PDS,
        excluded_categories=[],
    )
    model = PDTFModel(Data(loader), ExecutionLogger())
    model.build()

    started: float = time.perf_counter()
    # Com 1 s a primeira etapa pode acabar sem solução; o que importa é parar.
    with contextlib.suppress(SolverTimeLimitError):
        model.solve(build_solve_settings(
            max_time_obj1=1.0, max_time_obj2=1.0, max_time_obj3=1.0, max_time_obj4=1.0,
            solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
            no_time_limit=False,
        ))

    # Folga larga para uma máquina ocupada; sem a parada, a busca em
    # data/default dura bem mais.
    assert time.perf_counter() - started <= 4.0 + 10.0


@pytest.fixture
def stub_redis(monkeypatch: pytest.MonkeyPatch) -> ScanningStubRedis:
    client = ScanningStubRedis()
    monkeypatch.setattr(api, "redis_client", client)
    return client


@pytest.fixture(scope="module")
def default_data() -> Data:
    loader = DataLoader.from_csvs(
        data_dir=DEFAULT_DIR,
        default_max_TO=DEFAULTS.max_TO,
        default_max_DELTA=DEFAULTS.max_DELTA,
        default_max_DR=DEFAULTS.max_DR,
        default_max_PDS=DEFAULTS.max_PDS,
        excluded_categories=[],
    )
    return Data(loader)


def record(client: ScanningStubRedis, job_id: str) -> dict[str, Any]:
    return json.loads(client.store[job_key(job_id)])


def progress(client: ScanningStubRedis, job_id: str) -> dict[str, Any] | None:
    raw: str | None = client.store.get(progress_key(job_id))
    return json.loads(raw) if raw else None


def stage_one_status(client: ScanningStubRedis, job_id: str) -> str:
    current: dict[str, Any] | None = progress(client, job_id)
    return str(current["stages"][0]["status"]) if current else "PENDING"


@pytest.fixture
def running_job(
    stub_redis: ScanningStubRedis, default_data: Data
) -> Iterator[tuple[str, threading.Thread]]:
    """Inicia uma execução e a entrega já com solução na etapa 1, buscando."""
    job_id: str = str(uuid.uuid4())
    renew_watch(stub_redis, job_id)
    worker = threading.Thread(
        target=api.run_solver_job, args=(job_id, default_data, LONG_SETTINGS), daemon=True
    )
    worker.start()
    wait_for(lambda: (progress(stub_redis, job_id) or {}).get("solutions", 0) > 0)
    yield job_id, worker
    # Uma falha no meio do teste não pode deixar a busca ocupando CPU.
    stub_redis.delete(pause_key(job_id))
    if record(stub_redis, job_id)["status"] in api.LIVE_STATUSES:
        api.abort_run(job_id)
    worker.join(30.0)


def pause(client: ScanningStubRedis, job_id: str) -> dict[str, Any]:
    api.pause_run(job_id)
    wait_for(lambda: record(client, job_id)["status"] == "PAUSED")
    return record(client, job_id)


def test_a_paused_run_reports_its_best_solution_and_stops_the_clock(
    stub_redis: ScanningStubRedis, running_job: tuple[str, threading.Thread]
) -> None:
    job_id, worker = running_job

    paused = pause(stub_redis, job_id)

    assert paused["data"]["solution"]["content"].count("\n") > 1
    assert set(paused["data"]["reports"]) >= {"global_results", "professors_results"}
    assert {k: v for k, v in paused["pause"].items() if k != "ends_at"} == {
        "slot_released": False, "waiting_slot": False,
    }
    status: dict[str, Any] = api.get_solve_status(job_id)
    assert "ends_at" not in status["pause"]
    assert 0 < status["pause"]["seconds_left"] <= api.PAUSED_MAX_SECONDS
    elapsed: float = progress(stub_redis, job_id)["elapsed"]  # type: ignore[index]
    time.sleep(1.5)
    assert progress(stub_redis, job_id)["elapsed"] == elapsed  # type: ignore[index]

    api.resume_run(job_id)
    wait_for(lambda: record(stub_redis, job_id)["status"] == "RUNNING")
    wait_for(lambda: progress(stub_redis, job_id)["elapsed"] > elapsed + 0.5)  # type: ignore[index]


def test_ending_a_paused_run_completes_it_with_the_best_solution(
    stub_redis: ScanningStubRedis, running_job: tuple[str, threading.Thread]
) -> None:
    job_id, worker = running_job
    pause(stub_redis, job_id)

    api.abort_run(job_id)
    worker.join(30.0)

    assert not worker.is_alive()
    assert record(stub_redis, job_id)["status"] == "COMPLETED"
    assert record(stub_redis, job_id)["data"]["status"] == "ABORTED"
    assert pause_key(job_id) not in stub_redis.store


def test_a_paused_run_nobody_watches_ends_with_its_best_solution(
    stub_redis: ScanningStubRedis, running_job: tuple[str, threading.Thread]
) -> None:
    job_id, worker = running_job
    pause(stub_redis, job_id)

    stub_redis.delete(watch_key(job_id))
    worker.join(30.0)

    assert not worker.is_alive()
    assert record(stub_redis, job_id)["status"] == "COMPLETED"
    assert record(stub_redis, job_id)["data"]["status"] == "ABORTED"


def test_a_pause_past_its_limit_ends_with_the_best_solution(
    stub_redis: ScanningStubRedis,
    running_job: tuple[str, threading.Thread],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    job_id, worker = running_job
    pause(stub_redis, job_id)
    # Só depois de ver PAUSED, senão a execução pode acabar antes de ser vista
    # pausada.
    monkeypatch.setattr(api, "PAUSED_MAX_SECONDS", 0.0)

    worker.join(30.0)

    assert not worker.is_alive()
    assert record(stub_redis, job_id)["status"] == "COMPLETED"
    assert record(stub_redis, job_id)["data"]["status"] == "ABORTED"


def test_the_paused_report_carries_the_log_and_the_elapsed_time(
    stub_redis: ScanningStubRedis, running_job: tuple[str, threading.Thread]
) -> None:
    job_id, _ = running_job

    paused = pause(stub_redis, job_id)

    assert paused["data"]["status"] == "PAUSED"
    assert paused["data"]["objective_statuses"] == {
        "1": "PAUSED", "2": "PENDING", "3": "PENDING", "4": "PENDING",
    }
    assert paused["data"]["stage_solutions"]["1"] > 0
    assert any("Solving stage 1/4" in line for line in paused["data"]["log"])
    assert float(paused["data"]["solver_time"].rstrip("s")) > 0


def test_a_long_pause_gives_up_the_slot_and_resuming_waits_for_one(
    stub_redis: ScanningStubRedis,
    running_job: tuple[str, threading.Thread],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    job_id, worker = running_job
    monkeypatch.setattr(api, "PAUSED_SLOT_SECONDS", 0.5)
    pause(stub_redis, job_id)
    wait_for(lambda: record(stub_redis, job_id)["pause"]["slot_released"])

    taken: int = 0
    while api.solver_semaphore.acquire(blocking=False):
        taken += 1
    try:
        api.resume_run(job_id)
        wait_for(lambda: record(stub_redis, job_id)["pause"]["waiting_slot"])
        assert record(stub_redis, job_id)["status"] == "PAUSED"
    finally:
        for _ in range(taken):
            api.solver_semaphore.release()

    wait_for(lambda: record(stub_redis, job_id)["status"] == "RUNNING")


def test_a_skip_while_paused_reaches_the_process_only_when_it_continues(
    stub_redis: ScanningStubRedis, default_data: Data, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Parado, o processo não lê o pipe; SKIPs repetidos o encheriam."""
    sent: list[tuple[bool, tuple[Any, ...]]] = []

    class RecordedProcess(SolveProcess):
        stopped: bool = False

        def suspend(self) -> None:
            super().suspend()
            self.stopped = True

        def resume(self) -> None:
            super().resume()
            self.stopped = False

        def send(self, *message: Any) -> None:
            sent.append((self.stopped, message))
            super().send(*message)

    monkeypatch.setattr(api, "SolveProcess", RecordedProcess)
    job_id: str = str(uuid.uuid4())
    renew_watch(stub_redis, job_id)
    worker = threading.Thread(
        target=api.run_solver_job, args=(job_id, default_data, LONG_SETTINGS), daemon=True
    )
    worker.start()
    try:
        wait_for(lambda: (progress(stub_redis, job_id) or {}).get("solutions", 0) > 0)
        pause(stub_redis, job_id)

        for _ in range(3):
            api.skip_objective(job_id)
            wait_for(lambda: control_key(job_id) not in stub_redis.store)

        assert ("command", "SKIP") not in [message for _, message in sent]
        api.resume_run(job_id)
        # Com 120 s de orçamento, só o SKIP encerra a etapa 1 a tempo.
        wait_for(lambda: stage_one_status(stub_redis, job_id) not in ("PENDING", "RUNNING"))
        skips: list[bool] = [stopped for stopped, msg in sent if msg == ("command", "SKIP")]
        assert skips == [False]
    finally:
        stub_redis.delete(pause_key(job_id))
        if record(stub_redis, job_id)["status"] in api.LIVE_STATUSES:
            api.abort_run(job_id)
        worker.join(30.0)


def test_a_run_whose_process_ends_without_a_result_fails_and_frees_its_slot(
    stub_redis: ScanningStubRedis, default_data: Data, monkeypatch: pytest.MonkeyPatch
) -> None:
    started: list[SolveProcess] = []

    class RecordedProcess(SolveProcess):
        def __init__(self, *args: Any) -> None:
            super().__init__(*args)
            started.append(self)

    monkeypatch.setattr(api, "SolveProcess", RecordedProcess)
    renew_watch(stub_redis, "killed")
    worker = threading.Thread(
        target=api.run_solver_job, args=("killed", default_data, LONG_SETTINGS), daemon=True
    )
    worker.start()
    wait_for(lambda: (progress(stub_redis, "killed") or {}).get("solutions", 0) > 0)

    os.kill(started[0]._process.pid, signal.SIGKILL)  # type: ignore[arg-type]
    worker.join(30.0)

    assert record(stub_redis, "killed")["status"] == "FAILED"
    taken: int = 0
    while api.solver_semaphore.acquire(blocking=False):
        taken += 1
    for _ in range(taken):
        api.solver_semaphore.release()
    assert taken == api.SOLVER_SLOTS, "a slot leaked"


def test_a_queued_run_cannot_be_paused(stub_redis: ScanningStubRedis) -> None:
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": "RUNNING"}))

    with pytest.raises(HTTPException) as excinfo:
        api.pause_run(job_id)

    assert excinfo.value.status_code == 409
    assert pause_key(job_id) not in stub_redis.store


@pytest.mark.parametrize("action", [api.pause_run, api.resume_run])
def test_a_finished_run_refuses_pause_and_resume(
    stub_redis: ScanningStubRedis, action: Callable[[str], Any]
) -> None:
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": "COMPLETED"}))

    with pytest.raises(HTTPException) as excinfo:
        action(job_id)

    assert excinfo.value.status_code == 409


def test_the_startup_sweep_fails_a_paused_run(stub_redis: ScanningStubRedis) -> None:
    stub_redis.setex(job_key("p"), 3600, json.dumps({"status": "PAUSED"}))
    stub_redis.setex(pause_key("p"), 3600, "1")

    assert api.fail_stale_jobs() == 1

    assert record(stub_redis, "p")["status"] == "FAILED"
    assert pause_key("p") not in stub_redis.store


def test_polling_a_paused_run_renews_its_lease(stub_redis: ScanningStubRedis) -> None:
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": "PAUSED"}))

    api.get_solve_status(job_id)

    assert watch_key(job_id) in stub_redis.store
