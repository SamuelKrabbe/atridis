"""Testes no nível HTTP: o app ASGI inteiro, com roteamento, parser multipart
e handlers de exceção.

Chamam o app pelo protocolo ASGI, sem cliente HTTP, porque o TestClient
exige o httpx, que não é dependência do projeto.
"""
import asyncio
import json
import threading
import uuid
from collections.abc import Iterable
from typing import Any

import pytest
import redis
from fastapi import BackgroundTasks

import app as api
from src.api_deps import build_data
from src.data import Data
from src.solve_progress import job_key, watch_key
from src.utils.exceptions import (
    DataValidationError,
    ModelInfeasibleError,
    ModelStateError,
    PDTFModelError,
    SolverTimeLimitError,
)
from tests.builders import discipline, klass, make_data, professor
from tests.test_solve_queue import ScanningStubRedis


async def send_request(
    sent: list[dict[str, Any]],
    method: str,
    path: str,
    query: str = "",
    body: bytes = b"",
    headers: Iterable[tuple[str, str]] = (),
) -> None:
    """Passa uma requisição pelo app, guardando em `sent` o que ele envia."""
    pending: list[dict[str, Any]] = [
        {"type": "http.request", "body": body, "more_body": False}
    ]

    async def receive() -> dict[str, Any]:
        return pending.pop(0) if pending else {"type": "http.disconnect"}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    await api.app({
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": query.encode(),
        "headers": [(name.encode(), value.encode()) for name, value in headers],
        "client": ("127.0.0.1", 1234),
        "server": ("testserver", 80),
    }, receive, send)


def response(sent: list[dict[str, Any]]) -> tuple[int, dict[str, str], Any]:
    """Status, cabeçalhos e corpo JSON do que o app enviou."""
    start: dict[str, Any] = next(m for m in sent if m["type"] == "http.response.start")
    body: bytes = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    headers: dict[str, str] = {k.decode(): v.decode() for k, v in start["headers"]}
    return start["status"], headers, json.loads(body)


def call(method: str, path: str, **kwargs: Any) -> tuple[int, dict[str, str], Any]:
    sent: list[dict[str, Any]] = []
    asyncio.run(send_request(sent, method, path, **kwargs))
    return response(sent)


def multipart(parts: list[tuple[str, str, bytes]]) -> tuple[bytes, tuple[str, str]]:
    """Corpo multipart de (campo, arquivo, conteúdo) e seu cabeçalho."""
    boundary: str = "atridis-test-boundary"
    body: bytes = b"".join(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
            "Content-Type: text/csv\r\n\r\n"
        ).encode() + content + b"\r\n"
        for field, filename, content in parts
    ) + f"--{boundary}--\r\n".encode()
    return body, ("content-type", f"multipart/form-data; boundary={boundary}")


class RefusingRedis:
    """Falha em qualquer comando: prova que o handler nem chegou ao Redis."""

    def __getattr__(self, name: str) -> Any:
        raise AssertionError(f"Redis called: {name}")


@pytest.fixture
def stub_redis(monkeypatch: pytest.MonkeyPatch) -> ScanningStubRedis:
    client = ScanningStubRedis()
    monkeypatch.setattr(api, "redis_client", client)
    return client


@pytest.mark.parametrize(("exc", "status"), [
    (DataValidationError(["A planilha tem um erro."]), 422),
    (ModelInfeasibleError("infeasible", user_message="O modelo é inviável."), 422),
    (ModelStateError("bad state", user_message="Estado inesperado."), 409),
])
def test_each_domain_error_reaches_the_client_with_its_status_and_portuguese_message(
    monkeypatch: pytest.MonkeyPatch, exc: PDTFModelError, status: int
) -> None:
    def raising() -> Data:
        raise exc

    monkeypatch.setitem(api.app.dependency_overrides, build_data, raising)

    code, _, body = call("POST", "/edit/context")

    assert code == status
    assert body["detail"]["message"] == exc.user_message
    assert isinstance(body["detail"]["errors"], list)


@pytest.mark.parametrize("exc", [
    SolverTimeLimitError("timed out", user_message="Tempo esgotado."),
    RuntimeError("boom"),
])
def test_any_other_error_is_a_bare_500(
    monkeypatch: pytest.MonkeyPatch, exc: Exception
) -> None:
    def raising() -> Data:
        raise exc

    monkeypatch.setitem(api.app.dependency_overrides, build_data, raising)
    sent: list[dict[str, Any]] = []

    # O Starlette responde e depois relança, para o servidor registrar.
    with pytest.raises(type(exc)):
        asyncio.run(send_request(sent, "POST", "/edit/context"))

    code, _, body = response(sent)
    assert code == 500
    assert body == {"detail": "Erro interno do servidor."}


@pytest.mark.parametrize("job_id", [
    "x", "abc:pause", str(uuid.uuid4()).upper(), "{" + str(uuid.uuid4()) + "}",
])
@pytest.mark.parametrize(("method", "template"), [
    ("GET", "/solve/status/{}"),
    ("POST", "/solve/{}/skip"),
    ("POST", "/solve/{}/abort"),
    ("POST", "/solve/{}/pause"),
    ("POST", "/solve/{}/resume"),
    ("POST", "/solve/{}/watch"),
])
def test_a_malformed_job_id_is_an_unknown_job_and_never_reaches_redis(
    monkeypatch: pytest.MonkeyPatch, job_id: str, method: str, template: str
) -> None:
    monkeypatch.setattr(api, "redis_client", RefusingRedis())

    code, _, body = call(method, template.format(job_id))

    assert code == 404
    assert body == {"detail": api.JOB_NOT_FOUND}


def test_an_unknown_job_is_404(stub_redis: ScanningStubRedis) -> None:
    code, _, body = call("GET", f"/solve/status/{uuid.uuid4()}")

    assert code == 404
    assert body == {"detail": api.JOB_NOT_FOUND}


def test_watching_a_finished_job_is_refused_without_renewing_its_lease(
    stub_redis: ScanningStubRedis,
) -> None:
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": "COMPLETED"}))

    code, _, body = call("POST", f"/solve/{job_id}/watch")

    assert code == 409
    assert body == {"detail": api.FINISHED_JOB}
    assert watch_key(job_id) not in stub_redis.store


def test_watching_a_live_job_renews_its_lease(stub_redis: ScanningStubRedis) -> None:
    job_id: str = str(uuid.uuid4())
    stub_redis.setex(job_key(job_id), 3600, json.dumps({"status": "PAUSED"}))

    code, _, _ = call("POST", f"/solve/{job_id}/watch")

    assert code == 202
    assert watch_key(job_id) in stub_redis.store


def test_an_unknown_path_is_refused_in_portuguese() -> None:
    code, _, body = call("GET", "/nada")

    assert code == 404
    assert body == {"detail": api.FRAMEWORK_REFUSALS[404]}


def test_a_wrong_method_is_refused_in_portuguese_with_the_allowed_one() -> None:
    code, headers, body = call("GET", "/solve")

    assert code == 405
    assert body == {"detail": api.FRAMEWORK_REFUSALS[405]}
    assert headers["allow"] == "POST"


def test_too_many_files_are_refused_in_portuguese() -> None:
    body, header = multipart([("solutions", f"s{i}.csv", b"a\n1\n") for i in range(1001)])

    code, _, payload = call("POST", "/compare", body=body, headers=[header])

    assert code == 400
    assert payload == {"detail": "A requisição enviou arquivos demais."}


def test_an_unreadable_form_is_refused_in_portuguese() -> None:
    code, _, payload = call(
        "POST", "/compare", body=b"--x\r\n",
        headers=[("content-type", "multipart/form-data")],
    )

    assert code == 400
    assert payload == {"detail": api.UNREADABLE_REQUEST}


@pytest.mark.parametrize(("query", "label"), [
    ("max_time_obj1=1e308", "Tempo máximo [s] do Objetivo 1 (satisfação global)"),
    ("max_time_obj4=86401", "Tempo máximo [s] do Objetivo 4 (equilíbrio da fragmentação)"),
    ("relax_obj3=10001", "Fator de relaxação do Objetivo 3 (fragmentação global)"),
    ("default_max_TO=10001", "Carga horária excedente máxima (TO)"),
])
def test_an_out_of_range_setting_is_named_by_its_label_in_the_ui(
    query: str, label: str
) -> None:
    code, _, body = call("POST", "/solve", query=query)

    assert code == 422
    assert body["detail"] == {
        "message": f"Valor inválido ou ausente na configuração do otimizador: {label}.",
        "errors": [],
    }


def test_two_bad_settings_are_both_named() -> None:
    code, _, body = call("POST", "/solve", query="max_time_obj1=0&relax_obj1=2")

    assert code == 422
    assert body["detail"]["message"] == (
        "Valores inválidos ou ausentes na configuração do otimizador: "
        "Tempo máximo [s] do Objetivo 1 (satisfação global); "
        "Fator de relaxação do Objetivo 1 (satisfação global)."
    )


def test_a_field_the_ui_does_not_name_falls_back_to_a_generic_message() -> None:
    code, _, body = call("POST", "/evaluate")

    assert code == 422
    assert body["detail"] == {"message": api.INVALID_SETTING, "errors": []}


class FlakyRedis(ScanningStubRedis):
    """Recusa as primeiras varreduras, como um Redis que ainda não subiu."""

    def __init__(self, failures: int) -> None:
        super().__init__()
        self.failures: int = failures
        self.scans: int = 0

    def scan_iter(self, match: str) -> list[str]:
        self.scans += 1
        if self.scans <= self.failures:
            raise redis.ConnectionError("redis down")
        return super().scan_iter(match)


def stale(client: ScanningStubRedis) -> str:
    """Grava o registro RUNNING de um processo anterior e devolve seu id."""
    job_id: str = str(uuid.uuid4())
    client.setex(job_key(job_id), 3600, json.dumps({
        "status": "RUNNING", "data": None, "error": None, "problems": [],
    }))
    return job_id


def test_the_startup_sweep_retries_until_redis_answers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = FlakyRedis(failures=2)
    monkeypatch.setattr(api, "redis_client", client)
    monkeypatch.setattr(api, "stale_jobs_swept", threading.Event())
    monkeypatch.setattr(api, "STALE_SWEEP_RETRY_SECONDS", 0.01)
    job_id: str = stale(client)

    asyncio.run(asyncio.wait_for(api.sweep_stale_jobs_until_done(), timeout=30.0))

    assert client.scans == 3
    assert api.stale_jobs_swept.is_set()
    assert json.loads(client.store[job_key(job_id)])["error"] == api.API_RESTARTED


def test_solve_sweeps_the_previous_process_before_queueing_its_own_job(
    stub_redis: ScanningStubRedis, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(api, "stale_jobs_swept", threading.Event())
    old_job: str = stale(stub_redis)
    data: Data = make_data(
        profs=[professor("A", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", semester=1, number=1)],
        eligibility={"A": ["DA"]},
    )

    queued: dict[str, Any] = asyncio.run(api.solve(
        background_tasks=BackgroundTasks(), data=data,
        max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=5.0, max_time_obj4=1.0,
        solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False, fixed=None,
    ))

    assert json.loads(stub_redis.store[job_key(old_job)])["status"] == "FAILED"
    assert json.loads(stub_redis.store[job_key(queued["job_id"])])["status"] == "PENDING"


def test_the_logged_redis_url_hides_credentials() -> None:
    assert api.redacted_url("redis://user:s3cret@cache:6379/0?password=x") == (
        "redis://cache:6379/0"
    )
    assert api.redacted_url("redis://localhost:6379") == "redis://localhost:6379"
