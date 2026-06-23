import time
from typing import Literal

LogLevel = Literal["INFO", "WARN", "ERROR"]

class ExecutionLogger:
    def __init__(self) -> None:
        self._start_time: float = 0.0
        self._lines: list[str] = []

    def start(self) -> None:
        self._start_time = time.perf_counter()
        self._lines = []

    def log(self, message: str, level: LogLevel = "INFO") -> None:
        elapsed = f"{time.perf_counter() - self._start_time:.2f}s" if self._start_time else "0.00s"
        line = f"[{elapsed:>8}] [{level:<5}] {message}"
        self._lines.append(line)
        print(line)

    def header(self, title: str) -> None:
        separator = "-" * 50
        for line in (separator, title, separator):
            self._lines.append(line)
            print(line)

    def lines(self) -> list[str]:
        return self._lines

