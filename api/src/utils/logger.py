"""Run log kept in memory, so a solve can hand its trace back over HTTP."""
import time
from typing import Literal

LogLevel = Literal["INFO", "WARN", "ERROR"]

class ExecutionLogger:
    """Collects timestamped lines while printing them to stdout.

    Unlike the stdlib logger, every line is retained: the API returns the whole
    run log in its response body, and the CLI prints it as it goes.
    """

    def __init__(self) -> None:
        self._start_time: float = 0.0
        self._lines: list[str] = []

    def start(self) -> None:
        """Resets the elapsed-time origin and discards any previous run's lines."""
        self._start_time = time.perf_counter()
        self._lines = []

    def log(self, message: str, level: LogLevel = "INFO") -> None:
        """Records one line, stamped with the time since start().

        Args:
            message: Text of the line.
            level: Severity tag shown in the line. Purely cosmetic; nothing
                filters on it.
        """
        elapsed = f"{time.perf_counter() - self._start_time:.2f}s" if self._start_time else "0.00s"
        line = f"[{elapsed:>8}] [{level:<5}] {message}"
        self._lines.append(line)
        print(line)

    def header(self, title: str) -> None:
        """Records a titled separator marking a new phase of the run."""
        separator = "-" * 50
        for line in (separator, title, separator):
            self._lines.append(line)
            print(line)

    def lines(self) -> list[str]:
        """Returns the live list of recorded lines, not a copy."""
        return self._lines

