"""Testes do processo de otimização visto dos dois lados do pipe."""
import multiprocessing
import os
import sys
import threading
from multiprocessing.connection import Connection
from typing import Any

import pytest

from src.config import build_solve_settings
from src.model.control import StagePlan
from src.solve_process import PipeSolveControl, SolveProcess
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, professor


@pytest.fixture
def pipe() -> tuple[PipeSolveControl, Connection]:
    """Retorna o controle do processo e a ponta do pipe que fica com a API."""
    child_end, api_end = multiprocessing.Pipe()
    logger: ExecutionLogger = ExecutionLogger()
    logger.start()
    return PipeSolveControl(child_end, logger), api_end


def received(conn: Connection) -> tuple[Any, ...]:
    assert conn.poll(10.0), "nothing arrived through the pipe"
    message: tuple[Any, ...] = conn.recv()
    return message


def test_each_event_crosses_the_pipe_with_its_arguments(
    pipe: tuple[PipeSolveControl, Connection],
) -> None:
    control, api_end = pipe
    plan: list[StagePlan] = [StagePlan(key="1", label="Satisfação global")]

    control.run_started(30.0, plan)
    control.stage_started(0, "1")
    control.heartbeat(1.5)

    assert received(api_end) == ("event", "run_started", (30.0, plan))
    assert received(api_end) == ("event", "stage_started", (0, "1"))
    assert received(api_end) == ("event", "heartbeat", (1.5,))


def test_abort_wins_over_skip_and_pause_and_lasts(
    pipe: tuple[PipeSolveControl, Connection],
) -> None:
    control, api_end = pipe
    for command in ("PAUSE", "SKIP", "ABORT"):
        api_end.send(("command", command))

    assert control.command() == "ABORT"
    assert control.command() == "ABORT"


def test_skip_and_pause_are_each_read_once_skip_first(
    pipe: tuple[PipeSolveControl, Connection],
) -> None:
    control, api_end = pipe
    api_end.send(("command", "PAUSE"))
    api_end.send(("command", "SKIP"))

    assert [control.command() for _ in range(3)] == ["SKIP", "PAUSE", None]


def test_a_command_sent_while_paused_is_kept_for_after_the_pause(
    pipe: tuple[PipeSolveControl, Connection],
) -> None:
    control, api_end = pipe
    assignment: list[tuple[int, int]] = [(1, 2)]
    pausing = threading.Thread(target=control.pause, args=(assignment,))
    pausing.start()

    kind, handed, log_lines = received(api_end)
    assert (kind, handed) == ("paused", assignment)
    assert isinstance(log_lines, list)
    api_end.send(("command", "SKIP"))
    api_end.send(("resume",))
    pausing.join(10.0)

    assert not pausing.is_alive()
    assert control.command() == "SKIP"
    assert control.command() is None


def test_an_unknown_command_is_an_error(
    pipe: tuple[PipeSolveControl, Connection],
) -> None:
    control, api_end = pipe
    api_end.send(("command", "REWIND"))

    with pytest.raises(ValueError):
        control.command()


@pytest.mark.skipif(sys.platform != "linux", reason="pidfd só existe no Linux")
def test_a_process_whose_pidfd_cannot_be_opened_is_killed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refuse(pid: int) -> int:
        raise OSError("no pidfd")

    monkeypatch.setattr(os, "pidfd_open", refuse)
    data = make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1)],
        eligibility={"A": ["DA"]},
    )
    settings = build_solve_settings(
        max_time_obj1=60.0, max_time_obj2=60.0, max_time_obj3=60.0, max_time_obj4=60.0,
        solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    )

    with pytest.raises(OSError, match="no pidfd"):
        SolveProcess(data, settings, None)

    assert not [
        child for child in multiprocessing.active_children() if child.name == "atridis-solve"
    ]
