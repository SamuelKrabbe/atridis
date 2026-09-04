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


@dataclass(frozen=True)
class StageValues:
    """How far one objective has got, in the units its report prints.

    Attributes:
        stage_value: The best value the objective has reached.
        bound: The best bound proved for it, or None where none is finite yet.
        abs_gap: Distance between the two, in the objective's own units.
        rel_gap: That distance as a share of the bound, in percent.
    """

    stage_value: float | int
    bound: float | None
    abs_gap: float | None
    rel_gap: float | None


class SolveControl(Protocol):
    """Progress sink and command source for one solve."""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        """Announces the whole plan before the first stage runs.

        Args:
            total_budget: Seconds the run may spend, or 0 when it has no time
                limit and the progress bar has nothing to fill towards.
            stages: The objectives, in the order they will run.
        """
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

    def solution_found(self, count: int, values: StageValues) -> None:
        """Reports an improved solution, and what it moved the numbers to.

        Args:
            count: Solutions the running objective has found.
            values: Its value, bound and gaps, already scaled for reporting.
        """
        ...

    def stage_values(self, key: str, values: StageValues) -> None:
        """Reports an objective's final numbers, once its stage has ended.

        The bound can tighten after the last improved solution, so these
        supersede whatever solution_found last reported.

        Args:
            key: Objective number.
            values: Its value, bound and gaps, already scaled for reporting.
        """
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

    def solution_found(self, count: int, values: StageValues) -> None:
        return None

    def stage_values(self, key: str, values: StageValues) -> None:
        return None

    def heartbeat(self, elapsed: float) -> None:
        return None

    def command(self) -> str | None:
        return None
