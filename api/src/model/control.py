"""The collaborator a running solve reports progress to and takes orders from.

Keeping this a protocol is what stops the model importing Redis: the API passes
an implementation that publishes to a job record, the CLI and the tests pass
one that does nothing.
"""
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class StagePlan:
    """One lexicographic objective, as announced before the run starts.

    Attributes:
        key: Objective number, "1" to "4".
        label: Human name, e.g. "Global satisfaction".
    """

    key: str
    label: str


class SolveControl(Protocol):
    """Progress sink and command source for one solve."""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        """Announces the whole plan before the first stage runs."""
        ...

    def stage_started(self, index: int, key: str) -> None:
        """Reports which objective is now running."""
        ...

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        """Reports the status an objective ended on and when it ended.

        Args:
            key: Objective number.
            status: CP-SAT status name, or "SKIPPED".
            elapsed: Seconds since the run started, at the moment it ended.
                This is where the objective's band ends on the progress bar.
        """
        ...

    def solution_found(self, count: int) -> None:
        """Reports how many solutions the running objective has found."""
        ...

    def heartbeat(self, elapsed: float) -> None:
        """Reports seconds since the solve started, every poll."""
        ...

    def command(self) -> str | None:
        """Returns "SKIP", "ABORT", or None when nothing is pending."""
        ...


class NullControl:
    """Discards everything and never commands. The default for solve()."""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        return None

    def stage_started(self, index: int, key: str) -> None:
        return None

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        return None

    def solution_found(self, count: int) -> None:
        return None

    def heartbeat(self, elapsed: float) -> None:
        return None

    def command(self) -> str | None:
        return None
