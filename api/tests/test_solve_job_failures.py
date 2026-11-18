"""Testes de como uma execução em segundo plano reporta falhas.

A execução responde pelo registro no Redis, não por código HTTP, então toda
falha de domínio precisa chegar como FAILED com seus problemas. O caso fácil de
esquecer é um DataValidationError na montagem: cairia no `except Exception` e
chegaria ao cliente como erro interno.
"""
import json
from typing import Any

import pytest

import app as api
from src.config import build_solve_settings
from src.data import Data
from src.solve_progress import job_key, renew_watch
from tests.builders import discipline, klass, make_data, professor
from tests.test_solve_progress import StubRedis

SETTINGS = build_solve_settings(
    max_time_obj1=2.0, max_time_obj2=1.0, max_time_obj3=2.0, max_time_obj4=1.0,
    solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    no_time_limit=False,
)


@pytest.fixture
def stub_redis(monkeypatch: pytest.MonkeyPatch) -> StubRedis:
    client = StubRedis()
    monkeypatch.setattr(api, "redis_client", client)
    return client


def run(client: StubRedis, job_id: str, data: Data) -> dict[str, Any]:
    """Roda uma execução e devolve seu registro.

    Cria o prazo de acompanhamento antes, como /solve: sem ele a execução se
    interrompe antes de começar.
    """
    renew_watch(client, job_id)
    api.run_solver_job(job_id, data, SETTINGS)
    return json.loads(client.store[job_key(job_id)])


def unbuildable() -> Data:
    """Monta dados que falham em S9: todo professor em categoria excluída."""
    return make_data(
        profs=[professor("A", category="S", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1)],
        eligibility={"A": ["DA"]},
    )


def solvable() -> Data:
    return make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1)],
        eligibility={"A": ["DA"]},
    )


def test_a_validation_failure_while_building_reaches_the_client(
    stub_redis: StubRedis,
) -> None:
    result = run(stub_redis, "job-1", unbuildable())

    assert result["status"] == "FAILED"
    assert result["problems"], "the client needs the problem, not a bare message"
    assert result["problems"][0]["code"] == "S9"
    assert result["problems"][0]["targets"], "S9 points at the professors sheet"


def test_that_failure_is_not_reported_as_an_internal_error(
    stub_redis: StubRedis,
) -> None:
    result = run(stub_redis, "job-2", unbuildable())

    assert "Erro interno do servidor" not in result["error"]


def test_a_failed_job_records_the_portuguese_message_without_the_log_tag(
    stub_redis: StubRedis,
) -> None:
    """O registro é o que a UI mostra; o texto em inglês fica no log."""
    # Sem prazo de acompanhamento, a execução se interrompe antes de começar.
    api.run_solver_job("job-4", solvable(), SETTINGS)
    result = json.loads(stub_redis.store[job_key("job-4")])

    assert result["status"] == "FAILED"
    assert result["error"] == api.NOT_STARTED


def test_a_solvable_instance_still_completes(stub_redis: StubRedis) -> None:
    result = run(stub_redis, "job-3", solvable())

    assert result["status"] == "COMPLETED"
    assert result["error"] is None
