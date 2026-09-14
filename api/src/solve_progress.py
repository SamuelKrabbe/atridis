"""Redis side of a running solve: what it publishes, what it is told to do

Progress has its own key rather than living in the job record: the solve thread
and the finalizer that writes COMPLETED would otherwise read-modify-write the
same value and one of them would lose.
"""
import json
from typing import Any

from src.model.control import StagePlan, StageValues


def job_key(job_id: str) -> str:
    """Returns the key a job's status and result are stored under."""
    return f"job:{job_id}"


def progress_key(job_id: str) -> str:
    """Returns the key a running solve publishes its progress under."""
    return f"job:{job_id}:progress"


def control_key(job_id: str) -> str:
    """Returns the key a pending command is written to."""
    return f"job:{job_id}:control"


def watch_key(job_id: str) -> str:
    """Returns the key a waiting client renews to keep its solve running."""
    return f"job:{job_id}:watch"


# Long enough to outlast a reload and the throttled polling of a backgrounded
# tab, short enough that an abandoned run frees its solver slot in a minute or
# two rather than never
WATCH_TTL_SECONDS: int = 120


def renew_watch(client: Any, job_id: str) -> None:
    """Renews the lease saying someone is still waiting on this job."""
    client.setex(watch_key(job_id), WATCH_TTL_SECONDS, "1")


def read_progress(client: Any, job_id: str) -> dict[str, Any] | None:
    """Returns the published progress, or None if the solve has not started.

    Args:
        client: A redis-py client
        job_id: The job whose progress to read

    Returns:
        The progress record, or None when nothing has been published
    """
    raw: str | None = client.get(progress_key(job_id))
    return json.loads(raw) if raw else None


def request_command(client: Any, job_id: str, command: str, ttl_seconds: int) -> None:
    """Queues "SKIP" or "ABORT" for a running solve to pick up."""
    client.setex(control_key(job_id), ttl_seconds, command)


def clear_progress(client: Any, job_id: str) -> None:
    """Drops the progress record once the job has a final result."""
    client.delete(progress_key(job_id))


class RedisSolveControl:
    """Publishes a solve's progress and reads its pending command.

    Every callback rewrites the whole record, which is cheap (a few hundred
    bytes) and keeps the reader from ever seeing a half-updated one.
    """

    def __init__(self, job_id: str, client: Any, ttl_seconds: int) -> None:
        self._job_id: str = job_id
        self._client: Any = client
        self._ttl: int = ttl_seconds
        self._record: dict[str, Any] = {
            "stage_index": 0, "stage_key": "", "stage_label": "",
            "solutions": 0, "elapsed": 0.0, "total_budget": 0.0, "stages": [],
        }
        # An abort applies to the run, so it is remembered once seen.
        self._aborted: bool = False
        # Elapsed at the last published heartbeat. The watchdog beats four
        # times a second; the bar interpolates, so one write a second is enough.
        self._beat_published: float = -1.0

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        self._record["total_budget"] = total_budget
        # Value, bound and gaps stay null until the objective's first solution.
        self._record["stages"] = [
            {
                "key": stage.key, "label": stage.label, "status": "PENDING",
                "ended_at": None, "solutions": 0, "stage_value": None,
                "bound": None, "abs_gap": None, "rel_gap": None,
            }
            for stage in stages
        ]
        self._publish()

    def stage_started(self, index: int, key: str) -> None:
        self._record["stage_index"] = index
        self._record["stage_key"] = key
        self._record["solutions"] = 0
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["status"] = "RUNNING"
                self._record["stage_label"] = stage["label"]
        self._publish()

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["status"] = status
                stage["ended_at"] = round(elapsed, 2)
        self._publish()

    def solution_found(self, count: int, values: StageValues) -> None:
        key: str = self._record["stage_key"]
        # Twice on purpose: the top-level count is the running objective's and
        # is what enables Skip; the row keeps its own once the run moves on.
        self._record["solutions"] = count
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["solutions"] = count
        self._apply_values(key, values)
        self._publish()

    def stage_values(self, key: str, values: StageValues) -> None:
        self._apply_values(key, values)
        self._publish()

    def _apply_values(self, key: str, values: StageValues) -> None:
        """Writes one objective's value, bound and gaps onto its own row."""
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["stage_value"] = values.stage_value
                stage["bound"] = values.bound
                stage["abs_gap"] = values.abs_gap
                stage["rel_gap"] = values.rel_gap

    def heartbeat(self, elapsed: float) -> None:
        self._record["elapsed"] = round(elapsed, 2)
        if elapsed - self._beat_published < 1.0:
            return
        self._beat_published = elapsed
        self._publish()

    def command(self) -> str | None:
        if self._aborted:
            return "ABORT"
        # A skip applies to one stage, so it is taken off the key as it is read.
        pending: str | None = self._client.getdel(control_key(self._job_id))
        # An unlimited run left by a closed tab would hold its solver slot until
        # it proved optimality, and two of those take the API's last one.
        if pending is None and not self._client.exists(watch_key(self._job_id)):
            pending = "ABORT"
        if pending == "ABORT":
            self._aborted = True
        return pending

    def _publish(self) -> None:
        self._client.setex(
            progress_key(self._job_id), self._ttl, json.dumps(self._record)
        )
        # Written once at submit, so a run past the TTL would outlive it.
        self._client.expire(job_key(self._job_id), self._ttl)
