"""Log da execução guardado em memória, para a API devolvê-lo por HTTP."""
import time
from typing import Literal

LogLevel = Literal["INFO", "WARN", "ERROR"]

class ExecutionLogger:
    """Imprime cada linha no stdout e a guarda: a API devolve o log inteiro."""

    def __init__(self) -> None:
        self._start_time: float = 0.0
        self._lines: list[str] = []

    def start(self) -> None:
        """Zera o cronômetro e descarta as linhas anteriores."""
        self._start_time = time.perf_counter()
        self._lines = []

    def log(self, message: str, level: LogLevel = "INFO") -> None:
        """Registra uma linha com o tempo desde start().

        Args:
            level: Só aparece na linha; nada filtra por ela.
        """
        elapsed = f"{time.perf_counter() - self._start_time:.2f}s" if self._start_time else "0.00s"
        line = f"[{elapsed:>8}] [{level:<5}] {message}"
        self._lines.append(line)
        print(line)

    def header(self, title: str) -> None:
        """Registra um título entre separadores, marcando uma nova fase."""
        separator = "-" * 50
        for line in (separator, title, separator):
            self._lines.append(line)
            print(line)

    def lines(self) -> list[str]:
        """Retorna a própria lista interna, não uma cópia."""
        return self._lines

