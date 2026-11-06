"""Testes do RedisSolveControl, com um dict no lugar do servidor Redis."""
import json
from typing import Any

from src.model.control import StagePlan, StageValues
from src.solve_progress import (
    RedisSolveControl,
    clear_progress,
    control_key,
    job_key,
    progress_key,
    read_progress,
    renew_watch,
    request_command,
    watch_key,
)

PLAN: list[StagePlan] = [
    StagePlan(key="1", label="Satisfação global"),
    StagePlan(key="2", label="Equilíbrio da satisfação"),
]


class StubRedis:
    """Os comandos Redis que `src.solve_progress` usa, sobre um dict."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}

    def setex(self, key: str, ttl: int, value: str) -> None:
        self.store[key] = value
        self.ttls[key] = ttl

    def get(self, key: str) -> str | None:
        return self.store.get(key)

    def getdel(self, key: str) -> str | None:
        return self.store.pop(key, None)

    def delete(self, key: str) -> None:
        self.store.pop(key, None)

    def exists(self, key: str) -> int:
        return int(key in self.store)

    def expire(self, key: str, ttl: int) -> int:
        """Renova um TTL, ignorando chave já ausente, como o Redis."""
        if key not in self.store:
            return 0
        self.ttls[key] = ttl
        return 1


def published(client: StubRedis, job_id: str = "job-1") -> dict[str, Any]:
    raw = client.store[progress_key(job_id)]
    return json.loads(raw)


def test_the_plan_is_published_before_any_stage_runs() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)

    control.run_started(40.0, PLAN)

    record = published(client)
    assert record["total_budget"] == 40.0
    assert record["elapsed"] == 0.0
    assert [stage["key"] for stage in record["stages"]] == ["1", "2"]
    assert [stage["ended_at"] for stage in record["stages"]] == [None, None]
    assert {stage["status"] for stage in record["stages"]} == {"PENDING"}


def test_a_started_stage_becomes_the_active_one() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)

    control.stage_started(1, "2")

    record = published(client)
    assert record["stage_index"] == 1
    assert record["stage_key"] == "2"
    assert record["stage_label"] == "Equilíbrio da satisfação"
    assert record["stages"][1]["status"] == "RUNNING"
    assert record["solutions"] == 0, "the incumbent count belongs to one stage"


def test_a_finished_stage_keeps_its_status_and_when_it_ended() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)
    control.stage_started(0, "1")

    control.stage_finished("1", "OPTIMAL", 12.345)

    stage = published(client)["stages"][0]
    assert stage["status"] == "OPTIMAL"
    # Fim da faixa da etapa na barra de progresso; não muda depois.
    assert stage["ended_at"] == 12.35


def test_solutions_and_heartbeats_are_published() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)
    control.stage_started(0, "1")

    control.solution_found(
        3, StageValues(stage_value=410.0, bound=470.0, abs_gap=60.0, rel_gap=12.77)
    )
    control.heartbeat(12.5)

    record = published(client)
    assert record["solutions"] == 3
    assert record["elapsed"] == 12.5
    # Cada linha guarda sua contagem; a do topo é sempre da etapa em andamento,
    # e é ela que habilita o Skip.
    assert record["stages"][0]["solutions"] == 3
    assert record["stages"][1]["solutions"] == 0
    assert record["stages"][0]["stage_value"] == 410.0
    assert record["stages"][0]["rel_gap"] == 12.77


def test_an_objectives_value_and_gap_reach_its_own_row() -> None:
    """O que a UI lê para mostrar o gap de cada etapa durante a execução."""
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)
    control.stage_started(0, "1")

    control.stage_values(
        "1", StageValues(stage_value=439.45, bound=470.91, abs_gap=31.46, rel_gap=6.68)
    )

    stages = published(client)["stages"]
    assert stages[0]["stage_value"] == 439.45
    assert stages[0]["bound"] == 470.91
    assert stages[0]["abs_gap"] == 31.46
    assert stages[0]["rel_gap"] == 6.68
    # A etapa que ainda não rodou não tem o que mostrar.
    assert stages[1]["stage_value"] is None
    assert stages[1]["bound"] is None


def test_an_objective_without_a_proven_bound_reports_its_value_alone() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)
    control.stage_started(0, "1")

    control.stage_values(
        "1", StageValues(stage_value=380.0, bound=None, abs_gap=None, rel_gap=None)
    )

    stage = published(client)["stages"][0]
    assert stage["stage_value"] == 380.0
    assert stage["bound"] is None
    assert stage["rel_gap"] is None


def test_heartbeats_inside_the_same_second_are_not_republished() -> None:
    """O watchdog pulsa quatro vezes por segundo e a barra interpola entre
    publicações."""
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)

    control.heartbeat(4.0)
    control.heartbeat(4.25)
    assert published(client)["elapsed"] == 4.0

    control.heartbeat(5.1)
    assert published(client)["elapsed"] == 5.1


def test_a_publish_renews_the_job_records_ttl() -> None:
    """Sem isso, uma execução mais longa que o TTL perderia o próprio
    registro."""
    client = StubRedis()
    client.setex(job_key("job-1"), 3600, "{}")
    client.ttls[job_key("job-1")] = 12
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)

    control.run_started(40.0, PLAN)

    assert client.ttls[job_key("job-1")] == 3600


def test_a_publish_does_not_resurrect_a_job_record_that_expired() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)

    control.run_started(40.0, PLAN)

    assert job_key("job-1") not in client.store


def test_a_skip_is_consumed_once_and_an_abort_sticks() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    renew_watch(client, "job-1")

    request_command(client, "job-1", "SKIP", ttl_seconds=3600)
    assert control.command() == "SKIP"
    assert control.command() is None

    # A interrupção encerra a execução, então continua valendo mesmo depois
    # que a chave do comando some.
    request_command(client, "job-1", "ABORT", ttl_seconds=3600)
    assert control.command() == "ABORT"
    assert control_key("job-1") not in client.store
    assert control.command() == "ABORT"


def test_a_run_nobody_waits_on_any_more_aborts_itself() -> None:
    """Sem isso, uma execução sem limite de tempo ocuparia a vaga do otimizador
    sem ninguém acompanhando."""
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    renew_watch(client, "job-1")

    assert control.command() is None

    # Simula o prazo de acompanhamento vencendo quando as consultas param.
    client.delete(watch_key("job-1"))
    assert control.command() == "ABORT"


def test_a_renewed_lease_leaves_a_run_alone() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)

    for _ in range(3):
        renew_watch(client, "job-1")
        assert control.command() is None


def test_progress_is_readable_and_clearable() -> None:
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)

    assert read_progress(client, "job-1") is not None
    clear_progress(client, "job-1")
    assert read_progress(client, "job-1") is None
