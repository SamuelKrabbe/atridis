"""Tests for the Redis-backed control the API hands to a running solve

A dict-backed stub stands in for Redis: the point is what gets written and how
a command is consumed, neither of which needs a server.
"""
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
    """The five calls this module makes, over a dict"""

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
        """Renews a TTL, ignoring a key already gone, as Redis does."""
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
    # Where this objective's band ends on the bar, so it is never revised.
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
    # The row keeps its own count once the run moves past it; the top-level one
    # always belongs to the objective now running, which is what enables Skip.
    assert record["stages"][0]["solutions"] == 3
    assert record["stages"][1]["solutions"] == 0
    assert record["stages"][0]["stage_value"] == 410.0
    assert record["stages"][0]["rel_gap"] == 12.77


def test_an_objectives_value_and_gap_reach_its_own_row() -> None:
    """What the running ladder reads to show an objective's gap"""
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
    # The objective that has not run yet has nothing to show.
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
    """The watchdog beats four times a second and the bar interpolates."""
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    control.run_started(40.0, PLAN)

    control.heartbeat(4.0)
    control.heartbeat(4.25)
    assert published(client)["elapsed"] == 4.0

    control.heartbeat(5.1)
    assert published(client)["elapsed"] == 5.1


def test_a_publish_renews_the_job_records_ttl() -> None:
    """A solve longer than the TTL would otherwise outlive its own record."""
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

    # An abort ends the run, so the control keeps answering it even though the
    # key it came from is gone.
    request_command(client, "job-1", "ABORT", ttl_seconds=3600)
    assert control.command() == "ABORT"
    assert control_key("job-1") not in client.store
    assert control.command() == "ABORT"


def test_a_run_nobody_waits_on_any_more_aborts_itself() -> None:
    """Otherwise an unlimited run keeps its solver slot with nobody watching."""
    client = StubRedis()
    control = RedisSolveControl("job-1", client, ttl_seconds=3600)
    renew_watch(client, "job-1")

    assert control.command() is None

    # What the lease expiring looks like, once polling stops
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
