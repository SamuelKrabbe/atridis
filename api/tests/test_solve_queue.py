"""Testes da fila e das vagas do otimizador.

Uma execução na fila ainda atende a uma interrupção, a API recusa o que não
cabe na fila e um reinício marca como FAILED os registros que ninguém mais
executa.
"""
import json
import threading
import time
import uuid
from collections.abc import Callable
from typing import Any

import pytest

import app as api
from src.config import build_solve_settings
from src.data import Data
from src.solve_progress import (
    control_key,
    job_key,
    progress_key,
    renew_watch,
    request_command,
    watch_key,
)
from tests.builders import discipline, klass, make_data, professor
from tests.test_solve_progress import StubRedis

SETTINGS = build_solve_settings(
    max_time_obj1=2.0, max_time_obj2=1.0, max_time_obj3=2.0, max_time_obj4=1.0,
    solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    no_time_limit=False,
)


class ScanningStubRedis(StubRedis):
    """StubRedis com o `scan_iter` que `fail_stale_jobs` usa."""

    def scan_iter(self, match: str) -> list[str]:
        prefix: str = match.rstrip("*")
        return [key for key in list(self.store) if key.startswith(prefix)]


@pytest.fixture
def stub_redis(monkeypatch: pytest.MonkeyPatch) -> ScanningStubRedis:
    client = ScanningStubRedis()
    monkeypatch.setattr(api, "redis_client", client)
    return client


@pytest.fixture
def both_slots_taken() -> Any:
    for _ in range(api.SOLVER_SLOTS):
        api.solver_semaphore.acquire()
    yield
    for _ in range(api.SOLVER_SLOTS):
        api.solver_semaphore.release()


def solvable() -> Data:
    return make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1)],
        eligibility={"A": ["DA"]},
    )


def record(client: StubRedis, job_id: str) -> dict[str, Any]:
    return json.loads(client.store[job_key(job_id)])


def wait_for(condition: Callable[[], bool], timeout: float = 60.0) -> None:
    deadline: float = time.monotonic() + timeout
    while not condition():
        if time.monotonic() > deadline:
            raise AssertionError("condition not met in time")
        time.sleep(0.05)


def recorded_status(client: StubRedis, job_id: str) -> str | None:
    raw: str | None = client.store.get(job_key(job_id))
    return json.loads(raw)["status"] if raw else None


def test_a_queued_job_honours_an_abort_without_waiting_for_a_slot(
    stub_redis: ScanningStubRedis, both_slots_taken: None
) -> None:
    renew_watch(stub_redis, "queued")
    worker = threading.Thread(
        target=api.run_solver_job, args=("queued", solvable(), SETTINGS), daemon=True
    )
    worker.start()
    wait_for(lambda: recorded_status(stub_redis, "queued") == "RUNNING")

    request_command(stub_redis, "queued", "ABORT", 60)
    worker.join(30.0)

    assert not worker.is_alive(), "the job waited for a slot it was told not to take"
    assert record(stub_redis, "queued")["status"] == "FAILED"
    assert record(stub_redis, "queued")["error"] == api.NOT_STARTED


def test_a_queued_job_nobody_watches_gives_up_its_place(
    stub_redis: ScanningStubRedis, both_slots_taken: None
) -> None:
    renew_watch(stub_redis, "orphan")
    worker = threading.Thread(
        target=api.run_solver_job, args=("orphan", solvable(), SETTINGS), daemon=True
    )
    worker.start()
    wait_for(lambda: recorded_status(stub_redis, "orphan") == "RUNNING")
    # Algumas consultas de comando, com a espera da vaga já em curso.
    time.sleep(3 * api.PDTFModel.CONTROL_POLL_SECONDS)
    assert worker.is_alive(), "the job did not wait for a slot while watched"

    # O cliente que a enfileirou foi embora.
    stub_redis.delete(watch_key("orphan"))
    worker.join(30.0)

    assert not worker.is_alive()
    assert record(stub_redis, "orphan")["status"] == "FAILED"
    assert record(stub_redis, "orphan")["error"] == api.NOT_STARTED


def test_the_admission_counter_refuses_past_its_capacity() -> None:
    admission = api.JobAdmission(2)

    assert admission.try_acquire()
    assert admission.try_acquire()
    assert not admission.try_acquire()

    admission.release()
    assert admission.try_acquire()


def test_releasing_an_admission_that_was_never_taken_is_harmless() -> None:
    """run_solver_job sempre libera, mesmo chamado fora de /solve, como nos
    testes."""
    admission = api.JobAdmission(1)

    admission.release()

    assert admission.admitted == 0
    assert admission.try_acquire()


def test_a_finished_job_returns_its_admission(stub_redis: ScanningStubRedis) -> None:
    before: int = api.job_admission.admitted
    assert api.job_admission.try_acquire()
    renew_watch(stub_redis, "admitted")

    api.run_solver_job("admitted", solvable(), SETTINGS)

    assert api.job_admission.admitted == before


def test_a_job_whose_cleanup_fails_on_redis_still_returns_its_admission(
    stub_redis: ScanningStubRedis, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(key: str) -> None:
        raise ConnectionError("redis down")

    monkeypatch.setattr(stub_redis, "delete", refuse)
    before: int = api.job_admission.admitted
    assert api.job_admission.try_acquire()
    renew_watch(stub_redis, "unlucky")

    with pytest.raises(ConnectionError):
        api.run_solver_job("unlucky", solvable(), SETTINGS)

    assert api.job_admission.admitted == before


def test_the_startup_sweep_skips_a_record_it_cannot_read(
    stub_redis: ScanningStubRedis,
) -> None:
    stub_redis.setex(job_key("broken"), 3600, "not json")
    stub_redis.setex(job_key("p"), 3600, json.dumps({
        "status": "PENDING", "data": None, "error": None, "problems": [],
    }))

    assert api.fail_stale_jobs() == 1

    assert record(stub_redis, "p")["status"] == "FAILED"
    assert stub_redis.store[job_key("broken")] == "not json"


def test_the_startup_sweep_fails_the_jobs_a_dead_process_left_behind(
    stub_redis: ScanningStubRedis,
) -> None:
    for job_id, status in (("p", "PENDING"), ("r", "RUNNING"), ("c", "COMPLETED")):
        stub_redis.setex(job_key(job_id), 3600, json.dumps({
            "status": status, "data": None, "error": None, "problems": [],
        }))
    stub_redis.setex(progress_key("r"), 3600, "{}")
    stub_redis.setex(control_key("r"), 3600, "SKIP")

    assert api.fail_stale_jobs() == 2

    assert record(stub_redis, "p")["status"] == "FAILED"
    assert record(stub_redis, "r")["status"] == "FAILED"
    assert record(stub_redis, "r")["error"] == api.API_RESTARTED
    assert record(stub_redis, "c")["status"] == "COMPLETED"
    assert progress_key("r") not in stub_redis.store
    assert control_key("r") not in stub_redis.store


def test_a_control_that_raises_after_the_slot_is_taken_still_frees_it(
    stub_redis: ScanningStubRedis, monkeypatch: pytest.MonkeyPatch
) -> None:
    class RaisingControl(api.RedisSolveControl):
        def command(self) -> str | None:
            raise ConnectionError("redis down")

    monkeypatch.setattr(api, "RedisSolveControl", RaisingControl)

    api.run_solver_job("raising", solvable(), SETTINGS)

    assert record(stub_redis, "raising")["status"] == "FAILED"
    taken: int = 0
    while api.solver_semaphore.acquire(blocking=False):
        taken += 1
    for _ in range(taken):
        api.solver_semaphore.release()
    assert taken == api.SOLVER_SLOTS, "a slot leaked"


@pytest.mark.parametrize("status", ["PENDING", "RUNNING"])
def test_polling_a_live_job_renews_its_lease(stub_redis: ScanningStubRedis, status: str) -> None:
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": status}))

    api.get_solve_status(job_id)

    assert watch_key(job_id) in stub_redis.store


@pytest.mark.parametrize("status", ["COMPLETED", "FAILED"])
def test_polling_a_finished_job_leaves_no_lease_behind(
    stub_redis: ScanningStubRedis, status: str
) -> None:
    """O prazo de acompanhamento acaba com a execução; uma consulta tardia
    não pode recriá-lo."""
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": status}))

    assert api.get_solve_status(job_id)["status"] == status
    assert watch_key(job_id) not in stub_redis.store
