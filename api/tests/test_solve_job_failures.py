"""How a background solve reports a failure it cannot solve its way out of

A job answers through its Redis record, not through an HTTP status code, so
every domain failure has to arrive as FAILED carrying its problems. A
DataValidationError raised while building is the easy one to miss: left to the
catch-all, it reaches the client as an internal error with nothing to act on.
"""
import json
from typing import Any

import pytest

import app as api
from src.config import build_solve_settings
from src.data import Data
from src.solve_progress import job_key, renew_watch
from tests.builders import discipline, klass, make_data, professor

# The same dict-backed stub the progress tests drive RedisSolveControl with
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
    """Runs one job and returns its record.

    The lease is seeded first, as /solve does: a job nobody is watching aborts
    itself before it starts.
    """
    renew_watch(client, job_id)
    api.run_solver_job(job_id, data, SETTINGS)
    return json.loads(client.store[job_key(job_id)])


def unbuildable() -> Data:
    """Every professor in an excluded category, which fails S9"""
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
    """The record is what the UI shows; the English text belongs to the log."""
    # No lease, so the job aborts itself before it starts.
    api.run_solver_job("job-4", solvable(), SETTINGS)
    result = json.loads(stub_redis.store[job_key("job-4")])

    assert result["status"] == "FAILED"
    assert result["error"] == api.NOT_STARTED


def test_a_solvable_instance_still_completes(stub_redis: StubRedis) -> None:
    result = run(stub_redis, "job-3", solvable())

    assert result["status"] == "COMPLETED"
    assert result["error"] is None
