"""Estado de módulo de app.py, novo a cada teste."""
import asyncio
import threading

import pytest

import app as api


@pytest.fixture(autouse=True)
def fresh_solver_state(monkeypatch: pytest.MonkeyPatch) -> None:
    """Vagas, admissão e varredura de cada teste começam livres.

    Um teste que falha no meio deixaria vagas presas para os seguintes. O
    semáforo das avaliações fica preso ao event loop do primeiro cliente que
    espera nele. A varredura já vem feita: ela usa `scan_iter`, que nem todo
    stub tem.
    """
    monkeypatch.setattr(api, "solver_semaphore", threading.Semaphore(api.SOLVER_SLOTS))
    monkeypatch.setattr(
        api, "evaluation_semaphore", asyncio.Semaphore(api.EVALUATION_SLOTS)
    )
    monkeypatch.setattr(
        api, "job_admission", api.JobAdmission(api.SOLVER_SLOTS + api.MAX_QUEUED_JOBS)
    )
    swept: threading.Event = threading.Event()
    swept.set()
    monkeypatch.setattr(api, "stale_jobs_swept", swept)
