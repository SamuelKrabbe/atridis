"""API HTTP do Atridis."""
import asyncio
import json
import logging
import os
import threading
import time
import uuid
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Any

import pandas as pd
import redis
import uvicorn
from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse

from src.api_deps import build_data, read_solution_csv, read_upload
from src.config import DEFAULTS, SolveSettings, build_solve_settings
from src.data import Data
from src.edit import edit_context, fixed_assignments
from src.model import PDTFModel, SolutionEvaluator, SolutionReporter
from src.solve_process import SolveProcess
from src.solve_progress import (
    RedisSolveControl,
    clear_progress,
    control_key,
    job_key,
    pause_key,
    read_progress,
    renew_watch,
    request_command,
    watch_key,
)
from src.utils.exceptions import (
    DataValidationError,
    ModelInfeasibleError,
    ModelStateError,
    PDTFModelError,
    SolverTimeLimitError,
)
from src.utils.logger import ExecutionLogger
from src.utils.problems import Problem

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log: logging.Logger = logging.getLogger("atridis_api")

# Vazio se não definido: atrás do nginx a UI é de mesma origem e dispensa CORS.
origins: list[str] = [
    origin.strip() for origin in os.getenv("ALLOWED_ORIGINS", "").split(",") if origin.strip()
]
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")

# Os handlers chamam o Redis de forma síncrona no laço de eventos: com o Redis
# fora, o timeout curto impede que travem as demais requisições.
redis_client = redis.from_url(
    REDIS_URL, decode_responses=True, socket_timeout=2.0, socket_connect_timeout=2.0
)

# Cada otimização ocupa uma CPU durante todo o orçamento de tempo.
SOLVER_SLOTS = 2
solver_semaphore = threading.Semaphore(SOLVER_SLOTS)

# Cada execução na fila ocupa uma thread do pool do Starlette, então a fila tem
# teto e o excedente recebe 429.
MAX_QUEUED_JOBS = 4


class JobAdmission:
    """Conta as execuções admitidas e ainda não concluídas, até um teto.

    `release` sem nenhuma admitida não faz nada, então uma execução iniciada
    fora de /solve (como nos testes) dispensa o `try_acquire`.
    """

    def __init__(self, capacity: int) -> None:
        self._capacity: int = capacity
        self._admitted: int = 0
        self._lock: threading.Lock = threading.Lock()

    def try_acquire(self) -> bool:
        with self._lock:
            if self._admitted >= self._capacity:
                return False
            self._admitted += 1
            return True

    def release(self) -> None:
        with self._lock:
            if self._admitted == 0:
                log.warning("Job admission released with none admitted.")
                return
            self._admitted -= 1

    @property
    def admitted(self) -> int:
        with self._lock:
            return self._admitted


job_admission = JobAdmission(SOLVER_SLOTS + MAX_QUEUED_JOBS)

JOB_TTL_SECONDS = 3600

# Pausada além disto, a execução devolve a vaga e continuar exige outra.
PAUSED_SLOT_SECONDS = 180
# Pausada além disto, a execução termina com a melhor solução; senão, uma aba
# aberta e esquecida seguraria a admissão por tempo indefinido.
PAUSED_MAX_SECONDS = 1800

# Estados em que a execução ainda pode mudar; os demais são finais.
LIVE_STATUSES = ("PENDING", "RUNNING", "PAUSED")

JOB_NOT_FOUND = "Execução não encontrada: ela não existe ou expirou."
NOT_STARTED = "A execução foi interrompida antes de começar."
API_RESTARTED = (
    "A API foi reiniciada enquanto esta execução estava em andamento. Execute novamente."
)
SNAPSHOT_FAILED = "Não foi possível montar o relatório da melhor solução até agora."
TOO_MANY_JOBS = (
    f"A API já tem {SOLVER_SLOTS + MAX_QUEUED_JOBS} execuções em andamento ou na fila. "
    "Aguarde alguma terminar e tente novamente."
)


def fail_stale_jobs() -> int:
    """Marca como FAILED as execuções não terminadas de um processo anterior.

    Sem isso, após um reinício a UI consultaria até o TTL uma execução que
    nenhum processo roda. Supõe um único processo da API por Redis: com vários,
    um que subisse falharia as execuções dos outros.

    Returns:
        Quantos registros foram marcados.
    """
    marked: int = 0
    for key in redis_client.scan_iter(match="job:*"):
        # Chaves de progresso, controle e acompanhamento têm um segundo ':'.
        if key.count(":") != 1:
            continue
        raw: Any = redis_client.get(key)
        if raw is None:
            continue
        try:
            record: dict[str, Any] = json.loads(raw)
        except json.JSONDecodeError:
            log.warning(f"Skipping job record {key}: not JSON.")
            continue
        if record.get("status") not in LIVE_STATUSES:
            continue
        job_id: str = key.split(":", 1)[1]
        redis_client.setex(key, JOB_TTL_SECONDS, json.dumps({
            "status": "FAILED", "data": None, "error": API_RESTARTED, "problems": [],
        }))
        clear_progress(redis_client, job_id)
        redis_client.delete(control_key(job_id))
        redis_client.delete(watch_key(job_id))
        redis_client.delete(pause_key(job_id))
        marked += 1
    return marked


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Registra no log a subida, o encerramento e o estado do Redis.

    Com o Redis fora a API sobe mesmo assim; só os endpoints de /solve falham.
    """
    try:
        redis_client.ping()
        log.info(f"Connected to Redis successfully at {REDIS_URL}")
    except Exception as e:
        log.error(f"Failed to connect to Redis at {REDIS_URL}: {e}")
    else:
        try:
            stale: int = fail_stale_jobs()
        except Exception:
            log.exception("Could not sweep the job records left by a previous process")
        else:
            if stale:
                log.warning(f"Marked {stale} job(s) left by a previous process as FAILED.")

    log.info(f"{app.title} v{app.version} starting. Allowed origins: {origins}")
    yield
    log.info(f"{app.title} shut down successfully.")


app: FastAPI = FastAPI(
    title="Atridis API",
    description=(
        "Atridis (Atribuição de Disciplinas) - optimization system for discipline "
        "assignments using CP-SAT from OR-Tools."
    ),
    version="1.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

def problem_payload(problem: Problem) -> dict[str, Any]:
    return {
        "code": problem.code.value,
        "problem": problem.problem,
        "fix": problem.fix,
        "message": problem.message,
        "targets": [asdict(target) for target in problem.targets],
    }

def error_response(status_code: int, message: str, exc: PDTFModelError) -> JSONResponse:
    """Monta a resposta comum a toda exceção de domínio."""
    return JSONResponse(
        status_code=status_code,
        content={
            "detail": {
                "message": message,
                "errors": [problem_payload(problem) for problem in exc.problems],
            }
        },
    )

@app.exception_handler(DataValidationError)
async def data_validation_error_handler(request: Request, exc: DataValidationError) -> JSONResponse:
    return error_response(422, exc.user_message, exc)

@app.exception_handler(ModelInfeasibleError)
async def model_infeasible_error_handler(
    request: Request, exc: ModelInfeasibleError
) -> JSONResponse:
    return error_response(422, exc.user_message, exc)

@app.exception_handler(ModelStateError)
async def model_state_error_handler(request: Request, exc: ModelStateError) -> JSONResponse:
    return error_response(409, exc.user_message, exc)

@app.exception_handler(SolverTimeLimitError)
async def solver_time_limit_error_handler(
    request: Request, exc: SolverTimeLimitError
) -> JSONResponse:
    log.warning(f"Solver timed out: {exc}")
    return error_response(408, exc.user_message, exc)

# A mensagem do 422 do FastAPI é em inglês; o cliente recebe só os nomes dos
# campos inválidos.
@app.exception_handler(RequestValidationError)
async def request_validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    fields: list[str] = []
    for error in exc.errors():
        name: str = str(error["loc"][-1]) if error.get("loc") else "?"
        if name not in fields:
            fields.append(name)
    return JSONResponse(
        status_code=422,
        content={"detail": {
            "message": (
                "A requisição tem parâmetros inválidos ou ausentes: "
                f"{', '.join(fields)}."
            ),
            "errors": [],
        }},
    )

# 500 sem detalhes: nada interno chega ao cliente.
@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception(f"Unexpected error handling {request.method} {request.url.path}")
    return JSONResponse(status_code=500, content={"detail": "Erro interno do servidor."})


# Rodam fora do laço de eventos, pois o CP-SAT bloqueia.

def evaluate_assignment_thread(
    data: Data,
    logger: ExecutionLogger,
    assignment: list[tuple[int, int]],
) -> tuple[dict[str, Any], SolutionReporter]:
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    metrics: dict[str, Any] = evaluator.evaluate_assignment(assignment)
    assert evaluator.last_eval_model is not None
    reporter: SolutionReporter = SolutionReporter(evaluator.last_eval_model, staged=False)
    return metrics, reporter

def evaluate_solution_thread(
    data: Data,
    logger: ExecutionLogger,
    solution_df: pd.DataFrame,
) -> tuple[dict[str, Any], SolutionReporter]:
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    metrics: dict[str, Any] = evaluator.evaluate_solution(solution_df)
    assert evaluator.last_eval_model is not None
    reporter: SolutionReporter = SolutionReporter(
        evaluator.last_eval_model, staged=False
    )
    return metrics, reporter

def compare_solutions_thread(
    data: Data,
    logger: ExecutionLogger,
    solutions_dict: dict[str, pd.DataFrame],
) -> dict[str, pd.DataFrame]:
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    return evaluator.compare_solutions(solutions_dict)

def json_records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Converte o DataFrame em registros, trocando NaN por None.

    NaN não é JSON válido: a resposta falharia ao codificar e viraria um 500.
    """
    return df.astype(object).where(df.notna(), None).to_dict(orient="records")


def acquire_solver_slot(control: RedisSolveControl) -> bool:
    """Espera uma vaga do otimizador, desistindo se a execução for interrompida.

    Um `acquire()` simples só perceberia a interrupção (ou o prazo de
    acompanhamento vencido) depois de tomar a vaga. Um SKIP recebido na
    espera é descartado, pois ainda não há etapa.

    Returns:
        True com a vaga, que o chamador deve liberar; False se interrompida.
    """
    while not solver_semaphore.acquire(timeout=PDTFModel.CONTROL_POLL_SECONDS):
        if control.command() == "ABORT":
            return False
    return True


# “Então, Jesus lhes disse: Em verdade, em verdade vos digo: se não comerdes a
# carne do Filho do Homem, e não beberdes o Seu sangue, não tereis a vida em vós
# mesmos. Quem come a minha carne e bebe o meu sangue tem a vida eterna; e eu o
# ressuscitarei no último dia. Pois a minha carne é verdadeiramente uma comida e
# o meu sangue, verdadeiramente uma bebida. Quem come a minha carne e bebe o meu
# sangue permanece em mim e eu nele.”
# Jo 6,54-57

class SolverSlot:
    """A vaga de uma execução: a pausa longa a devolve, a retomada a pede."""

    def __init__(self) -> None:
        self.held: bool = False

    def try_take(self) -> bool:
        """Toma uma vaga livre sem esperar. True se a execução tem uma."""
        if not self.held and solver_semaphore.acquire(blocking=False):
            self.held = True
        return self.held

    def release(self) -> None:
        if self.held:
            self.held = False
            solver_semaphore.release()


def write_job(job_id: str, status: str, data: Any = None, **extra: Any) -> None:
    redis_client.setex(job_key(job_id), JOB_TTL_SECONDS, json.dumps({
        "status": status, "data": data, "error": None, "problems": [], **extra,
    }))


def paused_snapshot(
    data: Data,
    assignment: list[tuple[int, int]] | None,
    log_lines: list[str],
    progress: dict[str, Any],
) -> dict[str, Any] | None:
    """Relatórios da melhor solução até agora, no formato de uma COMPLETED.

    Args:
        log_lines: Registro da otimização até a pausa.
        progress: Progresso publicado até a pausa.

    Returns:
        None se a execução ainda não achou solução.
    """
    if assignment is None:
        return None
    _, reporter = evaluate_assignment_thread(data, ExecutionLogger(), assignment)
    stages: list[dict[str, Any]] = progress["stages"]
    return {
        "status": "PAUSED",
        "objective_statuses": {
            stage["key"]: "PAUSED" if stage["status"] == "RUNNING" else stage["status"]
            for stage in stages
        },
        "stage_solutions": {stage["key"]: stage["solutions"] for stage in stages},
        "solver_time": f"{progress['elapsed']:.2f}s",
        "log": log_lines,
        "solution": reporter.solution(),
        "reports": reporter.reports(),
        "excluded_categories": sorted(data.excluded_categories),
    }


def supervise_solve(
    job_id: str,
    control: RedisSolveControl,
    slot: SolverSlot,
    data: Data,
    settings: SolveSettings,
    fixed: Mapping[int, int] | None,
) -> dict[str, Any]:
    """Roda a otimização em outro processo e atende pausa, retomada e comandos.

    Repete no Redis os eventos do processo. Um ABORT, inclusive o do prazo de
    acompanhamento vencido, retoma o processo pausado para que ele termine
    com a melhor solução.

    Returns:
        Os dados de uma execução COMPLETED.

    Raises:
        PDTFModelError: A otimização falhou no processo.
        RuntimeError: O processo terminou sem resultado.
    """
    process: SolveProcess = SolveProcess(data, settings, fixed)
    finished: bool = False
    try:
        paused_since: float | None = None
        snapshot: dict[str, Any] | None = None
        snapshot_error: str | None = None
        waiting_slot: bool = False
        pause_sent: bool = False
        abort_sent: bool = False
        next_check: float = 0.0

        def write_paused() -> None:
            assert paused_since is not None
            ends_at: float = time.time() + PAUSED_MAX_SECONDS - (
                time.monotonic() - paused_since
            )
            write_job(
                job_id, "PAUSED", snapshot,
                error=snapshot_error,
                pause={
                    "slot_released": not slot.held,
                    "waiting_slot": waiting_slot,
                    "ends_at": ends_at,
                },
            )

        def send_command(command: str) -> None:
            try:
                process.send("command", command)
            except (BrokenPipeError, ConnectionResetError):
                # O processo pode ter acabado de enviar o resultado e fechado
                # o pipe; o próximo receive() o entrega ou acusa o EOF.
                log.warning(f"Job {job_id}: {command} not delivered, pipe closed.")

        def resume() -> None:
            nonlocal paused_since, waiting_slot
            process.resume()
            paused_since = None
            waiting_slot = False
            write_job(job_id, "RUNNING")
            log.info(f"Job {job_id} resumed.")

        while True:
            try:
                message: tuple[Any, ...] | None = process.receive(
                    max(0.0, next_check - time.monotonic())
                )
            except EOFError:
                process.stop()
                raise RuntimeError(
                    f"Solve process exited with code {process.exitcode} without a result."
                ) from None

            if message is not None:
                kind: str = message[0]
                if kind == "event":
                    getattr(control, message[1])(*message[2])
                elif kind == "paused":
                    process.suspend()
                    paused_since = time.monotonic()
                    pause_sent = False
                    log.info(f"Job {job_id} paused.")
                    # Retomada ou interrupção pedidas antes da pausa valer: o
                    # relatório nunca seria visto.
                    if abort_sent or not redis_client.exists(pause_key(job_id)):
                        resume()
                        continue
                    try:
                        snapshot = paused_snapshot(
                            data, message[1], message[2], control.progress()
                        )
                        snapshot_error = None
                    except Exception:
                        log.exception(f"Job {job_id}: could not report the paused solution")
                        snapshot, snapshot_error = None, SNAPSHOT_FAILED
                    write_paused()
                elif kind == "completed":
                    finished = True
                    result: dict[str, Any] = message[1]
                    return result
                elif kind == "failed":
                    finished = True
                    raise PDTFModelError(message[1], message[3], user_message=message[2])
                elif kind == "crashed":
                    raise RuntimeError(f"Solve process crashed:\n{message[1]}")
                else:
                    raise RuntimeError(f"Unexpected message from the solve process: {kind!r}")
                if time.monotonic() < next_check:
                    continue

            next_check = time.monotonic() + PDTFModel.CONTROL_POLL_SECONDS
            command: str | None = control.command()
            if (
                command is None and paused_since is not None
                and time.monotonic() - paused_since >= PAUSED_MAX_SECONDS
            ):
                log.info(f"Job {job_id} paused too long: ending with its best solution.")
                command = "ABORT"
            if command == "SKIP" or (command == "ABORT" and not abort_sent):
                send_command(command)
                abort_sent = abort_sent or command == "ABORT"

            if paused_since is None:
                if not pause_sent and not abort_sent and redis_client.exists(pause_key(job_id)):
                    send_command("PAUSE")
                    pause_sent = True
            elif abort_sent:
                resume()
            elif not redis_client.exists(pause_key(job_id)):
                if slot.try_take():
                    resume()
                elif not waiting_slot:
                    waiting_slot = True
                    # Quem pediu para continuar não deixou a execução esquecida.
                    paused_since = time.monotonic()
                    write_paused()
            elif waiting_slot:
                waiting_slot = False
                write_paused()
            elif slot.held and time.monotonic() - paused_since >= PAUSED_SLOT_SECONDS:
                slot.release()
                log.info(f"Job {job_id} paused too long: solver slot released.")
                write_paused()
    finally:
        process.stop(grace=2.0 if finished else 0.0)


def run_solver_job(
    job_id: str, data: Data, settings: SolveSettings, fixed: Mapping[int, int] | None = None
) -> None:
    """Executa uma otimização em segundo plano, gravando o status no Redis.

    Uma falha da otimização vai para o registro da execução e não é levantada;
    só uma falha do próprio Redis se propaga, depois de liberada a admissão.

    Args:
        fixed: id da turma -> id do professor, as turmas fixadas no editor.
    """
    key = job_key(job_id)
    control = RedisSolveControl(job_id, redis_client, JOB_TTL_SECONDS)
    slot: SolverSlot = SolverSlot()

    try:
        # RUNNING já na fila: uma interrupção não precisa esperar a vaga.
        write_job(job_id, "RUNNING")
        if not acquire_solver_slot(control):
            raise ModelStateError("Run aborted before it started.", user_message=NOT_STARTED)
        slot.held = True

        try:
            # Uma interrupção pode chegar logo após o acquire. Fica dentro do
            # try porque `command()` pode levantar e a vaga precisa ser
            # liberada.
            if control.command() == "ABORT":
                raise ModelStateError(
                    "Run aborted before it started.", user_message=NOT_STARTED
                )
            result: dict[str, Any] = supervise_solve(
                job_id, control, slot, data, settings, fixed
            )
        finally:
            slot.release()

        write_job(job_id, "COMPLETED", result)
        log.info(f"Job {job_id} finished successfully.")

    except PDTFModelError as exc:
        log.warning(f"Job {job_id} failed with business error: {exc}")
        payload: dict[str, Any] = {
            "status": "FAILED",
            "data": None,
            "error": exc.user_message,
            "problems": [problem_payload(problem) for problem in exc.problems],
        }
        redis_client.setex(key, JOB_TTL_SECONDS, json.dumps(payload))

    except Exception:
        log.exception(f"Job {job_id} unexpectedly failed")
        payload = {
            "status": "FAILED",
            "data": None,
            "error": "Erro interno do servidor durante a otimização.",
            "problems": [],
        }
        redis_client.setex(key, JOB_TTL_SECONDS, json.dumps(payload))

    finally:
        # Libera a admissão antes de tocar no Redis, que pode ser o que falhou:
        # senão /solve ficaria respondendo 429 para sempre.
        job_admission.release()
        # Progresso que sobrasse seria mesclado ao status da execução concluída.
        clear_progress(redis_client, job_id)
        redis_client.delete(control_key(job_id))
        redis_client.delete(watch_key(job_id))
        redis_client.delete(pause_key(job_id))


# A CSP do nginx em /api/docs só permite esta versão exata.
SWAGGER_UI = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.33.3"


@app.get("/docs", include_in_schema=False)
async def docs(request: Request) -> HTMLResponse:
    """Swagger UI, com o OpenAPI sob o prefixo do proxy."""
    return get_swagger_ui_html(
        openapi_url=request.scope.get("root_path", "").rstrip("/") + "/openapi.json",
        title=f"{app.title} - Swagger UI",
        swagger_js_url=f"{SWAGGER_UI}/swagger-ui-bundle.js",
        swagger_css_url=f"{SWAGGER_UI}/swagger-ui.css",
    )


@app.get("/")
async def root() -> dict[str, str]:
    return {"message": f"Welcome to {app.title}", "description": f"{app.description}"}

# `def`, não `async def`: com o Redis fora o ping bloqueia até o timeout, e um
# handler síncrono roda no threadpool, fora do laço de eventos.
@app.get("/health")
def health() -> dict[str, str]:
    """Responde ok se a API está no ar e alcança o Redis; senão, 503."""
    try:
        redis_client.ping()
    except redis.RedisError as exc:
        raise HTTPException(
            status_code=503,
            detail="A API está no ar, mas não alcança o Redis, onde as execuções são guardadas.",
        ) from exc
    return {"status": "ok"}

@app.post("/solve", status_code=202)
async def solve(
    background_tasks: BackgroundTasks,
    data: Data = Depends(build_data),
    # Segundos por etapa. inf e nan não são JSON e quebrariam toda consulta
    # posterior ao progresso.
    max_time_obj1: float = Query(DEFAULTS.max_time_obj1, gt=0, allow_inf_nan=False),
    max_time_obj2: float = Query(DEFAULTS.max_time_obj2, gt=0, allow_inf_nan=False),
    max_time_obj3: float = Query(DEFAULTS.max_time_obj3, gt=0, allow_inf_nan=False),
    max_time_obj4: float = Query(DEFAULTS.max_time_obj4, gt=0, allow_inf_nan=False),
    solver_debug_mode: bool = DEFAULTS.solver_debug_mode,
    # Fração do ótimo que as etapas seguintes devem manter; acima de 1 a etapa
    # seguinte seria INFEASIBLE.
    relax_obj1: float = Query(DEFAULTS.relax_obj1, ge=0, le=1, allow_inf_nan=False),
    relax_obj2: float = Query(DEFAULTS.relax_obj2, ge=0, le=1, allow_inf_nan=False),
    relax_obj3: int = Query(DEFAULTS.relax_obj3, ge=0),
    no_time_limit: bool = DEFAULTS.no_time_limit,
    # Turmas fixadas no editor, no formato do CSV de solução.
    fixed: UploadFile | None = File(None),
) -> dict[str, Any]:
    """Enfileira uma otimização e devolve o `job_id` na hora (202).

    Acompanhe por /solve/status/{job_id}. A execução só continua enquanto um
    cliente renova o prazo de acompanhamento, mesmo pausada; senão, ela se
    interrompe.

    Responde 422 se as turmas fixadas forem inválidas, 413 se o arquivo for
    grande demais e 429 se as vagas do otimizador e a fila estiverem cheias.
    """
    settings: SolveSettings = build_solve_settings(
        max_time_obj1=max_time_obj1,
        max_time_obj2=max_time_obj2,
        max_time_obj3=max_time_obj3,
        max_time_obj4=max_time_obj4,
        solver_debug_mode=solver_debug_mode,
        relax_obj1=relax_obj1,
        relax_obj2=relax_obj2,
        relax_obj3=relax_obj3,
        no_time_limit=no_time_limit,
    )

    fixed_classes: dict[int, int] = {}
    if fixed is not None:
        fixed_name: str = fixed.filename or "turmas fixadas"
        fixed_bytes: bytes = await read_upload(fixed, f"'{fixed_name}'")
        fixed_frame: pd.DataFrame = await asyncio.to_thread(
            read_solution_csv, fixed_bytes, fixed_name
        )
        fixed_classes = await asyncio.to_thread(fixed_assignments, data, fixed_frame)

    if not job_admission.try_acquire():
        raise HTTPException(status_code=429, detail=TOO_MANY_JOBS)

    job_id = str(uuid.uuid4())
    log.info(
        f"/solve request received -> Queued job {job_id} "
        f"(budgets={'none' if settings.no_time_limit else [s.budget for s in settings.stages]}, "
        f"solver_debug_mode={settings.debug})"
    )

    try:
        redis_client.setex(
            job_key(job_id),
            JOB_TTL_SECONDS,
            json.dumps({"status": "PENDING", "data": None, "error": None, "problems": []}),
        )
        renew_watch(redis_client, job_id)
    except Exception:
        # A execução não vai rodar, então a admissão não pode ficar presa.
        job_admission.release()
        raise

    if fixed_classes:
        log.info(f"Job {job_id}: {len(fixed_classes)} class(es) fixed by the client.")
    background_tasks.add_task(run_solver_job, job_id, data, settings, fixed_classes)

    return {"job_id": job_id, "status": "PENDING"}


@app.get("/solve/status/{job_id}")
async def get_solve_status(job_id: str) -> dict[str, Any]:
    """Status, progresso e, ao fim, o resultado de uma execução.

    `progress` é null enquanto a execução está na fila. Pausada (PAUSED),
    `data` traz os relatórios da melhor solução até agora, no formato de
    /evaluate, e `pause` diz se a vaga do otimizador foi devolvida e quantos
    segundos faltam para a pausa encerrar a execução. Cada consulta renova o
    prazo de acompanhamento. 404 se a execução não existe ou expirou.
    """
    raw_job = redis_client.get(job_key(job_id))
    if not raw_job:
        raise HTTPException(status_code=404, detail=JOB_NOT_FOUND)

    record: dict[str, Any] = json.loads(raw_job)
    # Renovar após o fim recriaria a chave que o worker já apagou.
    if record.get("status") in LIVE_STATUSES:
        renew_watch(redis_client, job_id)
    record["progress"] = read_progress(redis_client, job_id)
    pause: dict[str, Any] | None = record.get("pause")
    if pause is not None:
        pause["seconds_left"] = max(0.0, pause.pop("ends_at") - time.time())
    return record


FINISHED_JOB = "Esta execução já terminou e não aceita mais comandos."


def live_job_status(job_id: str) -> str:
    """Status de uma execução que ainda aceita comandos.

    Raises:
        HTTPException: 404 se a execução não existe ou expirou; 409 se já
            terminou.
    """
    raw_job = redis_client.get(job_key(job_id))
    if not raw_job:
        raise HTTPException(status_code=404, detail=JOB_NOT_FOUND)

    status: str = json.loads(raw_job).get("status", "")
    if status not in LIVE_STATUSES:
        raise HTTPException(status_code=409, detail=FINISHED_JOB)
    return status


def queue_command(job_id: str, command: str) -> dict[str, str]:
    """Envia SKIP ou ABORT a uma execução em andamento.

    Raises:
        HTTPException: 404 se a execução não existe ou expirou; 409 se já
            terminou.
    """
    live_job_status(job_id)
    request_command(redis_client, job_id, command, JOB_TTL_SECONDS)
    renew_watch(redis_client, job_id)
    log.info(f"Job {job_id}: {command} requested.")
    return {"job_id": job_id, "status": "ACCEPTED"}


@app.post("/solve/{job_id}/skip", status_code=202)
async def skip_objective(job_id: str) -> dict[str, str]:
    """Encerra a etapa atual com a melhor solução até agora."""
    return queue_command(job_id, "SKIP")


@app.post("/solve/{job_id}/abort", status_code=202)
async def abort_run(job_id: str) -> dict[str, str]:
    """Interrompe a execução, mantendo a melhor solução até agora.

    Vale também para uma execução pausada, que termina com a solução exibida.
    """
    return queue_command(job_id, "ABORT")


@app.post("/solve/{job_id}/pause", status_code=202)
async def pause_run(job_id: str) -> dict[str, str]:
    """Pausa a busca; o status passa a PAUSED com a melhor solução até agora.

    A busca continua de onde parou em /resume. 409 se a execução terminou ou
    ainda espera na fila.
    """
    status: str = live_job_status(job_id)
    if status == "PENDING" or read_progress(redis_client, job_id) is None:
        raise HTTPException(
            status_code=409,
            detail="A execução ainda espera na fila: não há busca para pausar.",
        )
    redis_client.setex(pause_key(job_id), JOB_TTL_SECONDS, "1")
    renew_watch(redis_client, job_id)
    log.info(f"Job {job_id}: PAUSE requested.")
    return {"job_id": job_id, "status": "ACCEPTED"}


@app.post("/solve/{job_id}/resume", status_code=202)
async def resume_run(job_id: str) -> dict[str, str]:
    """Continua uma execução pausada; se ela devolveu a vaga, espera por outra.

    409 se a execução já terminou.
    """
    live_job_status(job_id)
    redis_client.delete(pause_key(job_id))
    renew_watch(redis_client, job_id)
    log.info(f"Job {job_id}: RESUME requested.")
    return {"job_id": job_id, "status": "ACCEPTED"}


@app.post("/solve/{job_id}/watch", status_code=202)
async def watch_run(job_id: str) -> dict[str, str]:
    """Renova o prazo de acompanhamento sem consultar o status.

    Usado pela UI quando está em outra aba e parou de consultar. 404 se a
    execução não existe ou expirou.
    """
    if not redis_client.exists(job_key(job_id)):
        raise HTTPException(status_code=404, detail=JOB_NOT_FOUND)

    renew_watch(redis_client, job_id)
    return {"job_id": job_id, "status": "WATCHED"}


@app.post("/evaluate")
async def evaluate(
    data: Data = Depends(build_data),
    solution: UploadFile = File(...),
) -> dict[str, Any]:
    """Avalia uma solução enviada: métricas, log e relatórios."""
    log.info("/evaluate request received.")

    filename: str = solution.filename or "solução"
    sol_bytes: bytes = await read_upload(solution, f"'{filename}'")
    solution_df: pd.DataFrame = read_solution_csv(sol_bytes, filename)

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    metrics: dict[str, Any]
    reporter: SolutionReporter
    metrics, reporter = await asyncio.to_thread(
        evaluate_solution_thread, data, logger, solution_df
    )

    return {
        "status": "EVALUATED",
        "metrics": metrics,
        "log": logger.lines(),
        "solution": reporter.solution(),
        "reports": reporter.reports(),
        "excluded_categories": sorted(data.excluded_categories),
    }

@app.post("/edit/context")
async def get_edit_context(data: Data = Depends(build_data)) -> dict[str, Any]:
    """Limites dos professores e pesos positivos das turmas, para o editor."""
    log.info("/edit/context request received.")
    return edit_context(data)

@app.post("/compare")
async def compare(
    data: Data = Depends(build_data),
    solutions: list[UploadFile] = File(...),
) -> dict[str, Any]:
    """Compara de 2 a MAX_COMPARED_SOLUTIONS soluções lado a lado.

    Cada solução é identificada pelo nome do arquivo sem a extensão; nomes
    repetidos dão 400.
    """
    log.info(f"/compare request received. Evaluating {len(solutions)} solution files.")

    if len(solutions) < 2:
        raise HTTPException(
            status_code=400,
            detail="Envie ao menos 2 arquivos de solução para compará-los.",
        )

    # Antes de ler os arquivos, para que o excesso não apareça como erro no
    # arquivo que sobrou.
    max_solutions: int = SolutionEvaluator.MAX_COMPARED_SOLUTIONS
    if len(solutions) > max_solutions:
        raise HTTPException(
            status_code=400,
            detail=f"É possível comparar no máximo {max_solutions} arquivos de solução por vez.",
        )

    solutions_dict: dict[str, pd.DataFrame] = {}
    for sol_file in solutions:
        filename: str = sol_file.filename or "solução"
        label: str = os.path.splitext(filename)[0]
        # O rótulo vira cabeçalho de coluna: dois arquivos que diferem só na
        # extensão se sobrescreveriam em silêncio.
        if label in solutions_dict:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Dois arquivos de solução se chamam '{label}'. A comparação identifica "
                    "as soluções pelo nome do arquivo sem a extensão, então renomeie um deles."
                ),
            )
        file_bytes: bytes = await read_upload(sol_file, f"'{filename}'")
        solutions_dict[label] = read_solution_csv(file_bytes, filename)

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    comparison_dfs: dict[str, pd.DataFrame] = await asyncio.to_thread(
        compare_solutions_thread, data, logger, solutions_dict
    )

    return {
        "status": "COMPARED",
        "log": logger.lines(),
        "excluded_categories": sorted(data.excluded_categories),
        "global_comparison": json_records(comparison_dfs["global_comparison"]),
        "professors_comparison": json_records(comparison_dfs["professors_comparison"]),
    }

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
