"""Otimização num processo próprio, que a API pausa com SIGSTOP.

Só o processo da API grava no Redis; o da otimização envia cada evento do
SolveControl pelo pipe.

Mensagens do processo: ("event", método, argumentos), ("paused", atribuição,
log), ("completed", dados), ("failed", mensagem, mensagem ao usuário,
problemas) e ("crashed", traceback). Mensagens da API: ("command", comando) e
("resume",).
"""
import ctypes
import multiprocessing
import os
import signal
import sys
import threading
import traceback
from collections.abc import Mapping
from multiprocessing.connection import Connection
from multiprocessing.process import BaseProcess
from typing import Any

from src.config import SolveSettings
from src.data import Data
from src.model import PDTFModel, SolutionReporter
from src.model.control import StagePlan, StageValues
from src.utils.exceptions import PDTFModelError
from src.utils.logger import ExecutionLogger

# Um fork herdaria locks presos pelas threads do uvicorn e do CP-SAT.
_CONTEXT = multiprocessing.get_context("spawn")

_PR_SET_PDEATHSIG: int = 1


class PipeSolveControl:
    """SolveControl que fala com a API pelo pipe.

    Prioridade dos comandos: ABORT, depois SKIP, depois PAUSE.
    """

    def __init__(self, conn: Connection, logger: ExecutionLogger) -> None:
        self._conn: Connection = conn
        self._logger: ExecutionLogger = logger
        # solution_found chega pela thread do CP-SAT, os demais pela principal.
        self._send_lock: threading.Lock = threading.Lock()
        self._aborted: bool = False
        self._skip: bool = False
        self._pause: bool = False

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        self._send_event("run_started", total_budget, stages)

    def stage_started(self, index: int, key: str) -> None:
        self._send_event("stage_started", index, key)

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        self._send_event("stage_finished", key, status, elapsed)

    def solution_found(self, count: int, values: StageValues) -> None:
        self._send_event("solution_found", count, values)

    def stage_values(self, key: str, values: StageValues) -> None:
        self._send_event("stage_values", key, values)

    def heartbeat(self, elapsed: float) -> None:
        self._send_event("heartbeat", elapsed)

    def command(self) -> str | None:
        while self._conn.poll():
            self._receive(self._conn.recv())
        if self._aborted:
            return "ABORT"
        if self._skip:
            self._skip = False
            return "SKIP"
        if self._pause:
            self._pause = False
            return "PAUSE"
        return None

    def pause(self, assignment: list[tuple[int, int]] | None) -> None:
        self._send("paused", assignment, self._logger.lines())
        while True:
            message: tuple[Any, ...] = self._conn.recv()
            if message[0] == "resume":
                return
            self._receive(message)

    def _receive(self, message: tuple[Any, ...]) -> None:
        if message[0] != "command":
            raise ValueError(f"Unexpected message from the API process: {message[0]!r}")
        command: str = message[1]
        if command == "ABORT":
            self._aborted = True
        elif command == "SKIP":
            self._skip = True
        elif command == "PAUSE":
            self._pause = True
        else:
            raise ValueError(f"Unknown command from the API process: {command!r}")

    def _send_event(self, name: str, *args: Any) -> None:
        self._send("event", name, args)

    def _send(self, *message: Any) -> None:
        with self._send_lock:
            self._conn.send(message)


# “Vinde a mim, vós todos que estais aflitos sob o fardo, e eu vos aliviarei.
# Tomai meu jugo sobre vós e recebei minha doutrina, porque eu sou manso e
# humilde de coração e achareis o repouso para as vossas almas. Porque meu jugo
# é suave e meu peso é leve.”
# Mt 11,28-30

def _exit_with_parent(parent_pid: int) -> None:
    """Faz o kernel encerrar este processo quando a API sair (só no Linux).

    Raises:
        OSError: O prctl falhou.
    """
    if sys.platform == "linux":
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.prctl(_PR_SET_PDEATHSIG, signal.SIGKILL, 0, 0, 0) != 0:
            errno: int = ctypes.get_errno()
            raise OSError(errno, os.strerror(errno))
    # A API pode ter saído antes do prctl.
    if os.getppid() != parent_pid:
        os._exit(1)


def run_child(
    conn: Connection,
    parent_pid: int,
    data: Data,
    settings: SolveSettings,
    fixed: Mapping[int, int] | None,
) -> None:
    """Ponto de entrada do processo: resolve e envia o resultado pelo pipe."""
    _exit_with_parent(parent_pid)
    logger: ExecutionLogger = ExecutionLogger()
    logger.start()
    try:
        model: PDTFModel = PDTFModel(data, logger, fixed)
        model.build()
        model.solve(settings, control=PipeSolveControl(conn, logger))
        reporter: SolutionReporter = SolutionReporter(model)
        conn.send(("completed", {
            "status": model.final_status,
            "objective_statuses": model.stage_statuses,
            "stage_solutions": model.stage_solutions,
            "solver_time": f"{model.solver_total_time:.2f}s",
            "log": logger.lines(),
            "solution": reporter.solution(),
            "reports": reporter.reports(),
            "excluded_categories": sorted(data.excluded_categories),
        }))
    except PDTFModelError as exc:
        conn.send(("failed", exc.message, exc.user_message, exc.problems))
    except Exception:
        conn.send(("crashed", traceback.format_exc()))
    finally:
        conn.close()


class SolveProcess:
    """Processo da otimização de uma execução, visto da API.

    O PR_SET_PDEATHSIG dispara quando sai a *thread* que criou o processo:
    construa-o na thread que vive até o processo terminar.
    """

    def __init__(
        self, data: Data, settings: SolveSettings, fixed: Mapping[int, int] | None
    ) -> None:
        parent_end, child_end = _CONTEXT.Pipe()
        self._conn: Connection = parent_end
        self._process: BaseProcess = _CONTEXT.Process(
            target=run_child,
            args=(child_end, os.getpid(), data, settings, dict(fixed or {})),
            name="atridis-solve",
            daemon=True,
        )
        try:
            self._process.start()
        except BaseException:
            parent_end.close()
            raise
        finally:
            # Aberta aqui, esta ponta esconderia de recv() o EOF do processo.
            child_end.close()
        # Outro Process.start() pode colher este processo; o pidfd impede que
        # um sinal atinja um PID reaproveitado.
        try:
            self._pidfd: int | None = (
                os.pidfd_open(self._process.pid)
                if sys.platform == "linux" and self._process.pid is not None else None
            )
        except BaseException:
            self._process.kill()
            self._process.join()
            parent_end.close()
            raise

    def receive(self, timeout: float) -> tuple[Any, ...] | None:
        """Retorna a próxima mensagem do processo, ou None ao fim do prazo.

        Raises:
            EOFError: O processo fechou o pipe ou terminou.
        """
        if not self._conn.poll(timeout):
            return None
        message: tuple[Any, ...] = self._conn.recv()
        return message

    def send(self, *message: Any) -> None:
        self._conn.send(message)

    def suspend(self) -> None:
        self._signal(signal.SIGSTOP)

    def resume(self) -> None:
        """Continua o processo parado e o libera de pause()."""
        self._signal(signal.SIGCONT)
        self._conn.send(("resume",))

    def stop(self, grace: float = 0.0) -> None:
        """Espera o processo terminar por até `grace` s; depois o encerra."""
        if grace > 0:
            self._process.join(grace)
        if self._process.exitcode is None:
            self._process.kill()
            self._process.join()
        self._conn.close()
        if self._pidfd is not None:
            os.close(self._pidfd)
            self._pidfd = None

    @property
    def exitcode(self) -> int | None:
        return self._process.exitcode

    def _signal(self, signum: int) -> None:
        if self._pidfd is not None:
            signal.pidfd_send_signal(self._pidfd, signum)
        elif self._process.exitcode is None and self._process.pid is not None:
            os.kill(self._process.pid, signum)
