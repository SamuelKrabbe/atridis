"""HTTP surface: upload sheets, solve, evaluate, compare, edit, read a job"""
import asyncio
import json
import logging
import os
import threading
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
from src.model import PDTFModel, SolutionEvaluator, SolutionReporter, SolveControl
from src.solve_progress import (
    RedisSolveControl,
    clear_progress,
    control_key,
    job_key,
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

# Empty when unset: behind nginx the UI is same-origin and needs no CORS at all.
origins: list[str] = [
    origin.strip() for origin in os.getenv("ALLOWED_ORIGINS", "").split(",") if origin.strip()
]
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")

# Every handler talks to Redis synchronously on the event loop, so a stalled
# server must fail fast rather than freeze every request behind it.
redis_client = redis.from_url(
    REDIS_URL, decode_responses=True, socket_timeout=2.0, socket_connect_timeout=2.0
)

# A solve pins a CPU for its whole time budget, so only two run at once.
SOLVER_SLOTS = 2
solver_semaphore = threading.Semaphore(SOLVER_SLOTS)

# A job waiting for a slot holds a thread of the pool Starlette runs sync work
# on, so the queue is capped and anything past it is refused with a 429.
MAX_QUEUED_JOBS = 4


class JobAdmission:
    """Counts the jobs admitted but not yet finished, up to a cap.

    Not a semaphore: a release with nothing admitted is a no-op, so a job run
    outside /solve (the tests do) needs no matching acquire.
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

# How long a finished job stays readable in Redis before expiring (1 hour)
JOB_TTL_SECONDS = 3600

JOB_NOT_FOUND = "Execução não encontrada: ela não existe ou expirou."
NOT_STARTED = "A execução foi interrompida antes de começar."
API_RESTARTED = (
    "A API foi reiniciada enquanto esta execução estava em andamento. Execute novamente."
)
TOO_MANY_JOBS = (
    f"A API já tem {SOLVER_SLOTS + MAX_QUEUED_JOBS} execuções em andamento ou na fila. "
    "Aguarde alguma terminar e tente novamente."
)


def fail_stale_jobs() -> int:
    """Marks every job left PENDING or RUNNING by a previous process as FAILED.

    Redis persists the records, so a crash or restart would otherwise leave the
    UI polling a job no process is running until its TTL runs out. Assumes a
    single API process over this Redis: with several, one starting would fail
    the others' live jobs.

    Returns:
        How many records were marked
    """
    marked: int = 0
    for key in redis_client.scan_iter(match="job:*"):
        # Progress, control and watch keys carry a second colon.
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
        if record.get("status") not in ("PENDING", "RUNNING"):
            continue
        job_id: str = key.split(":", 1)[1]
        redis_client.setex(key, JOB_TTL_SECONDS, json.dumps({
            "status": "FAILED", "data": None, "error": API_RESTARTED, "problems": [],
        }))
        clear_progress(redis_client, job_id)
        redis_client.delete(control_key(job_id))
        redis_client.delete(watch_key(job_id))
        marked += 1
    return marked


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Logs startup and shutdown, and whether Redis answers.

    An unreachable Redis is logged, not raised: the API still starts, and only
    the solve endpoints, which keep their jobs there, fail.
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
    """Serializes one problem. `message` travels along, pre-assembled."""
    return {
        "code": problem.code.value,
        "problem": problem.problem,
        "fix": problem.fix,
        "message": problem.message,
        "targets": [asdict(target) for target in problem.targets],
    }

def error_response(status_code: int, message: str, exc: PDTFModelError) -> JSONResponse:
    """Builds the one body every domain exception returns.

    `errors` is empty when no sheet is responsible, and the frontend then shows
    `message` alone.
    """
    return JSONResponse(
        status_code=status_code,
        content={
            "detail": {
                "message": message,
                "errors": [problem_payload(problem) for problem in exc.problems],
            }
        },
    )

# 422 for input the user must fix, 409 for a solver in a bad state, 408 for a
# timeout. Anything else is logged and returned as a bare 500, so internals
# never reach the client.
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

# FastAPI's own 422, for a query parameter or upload field that failed its
# declared type or range. Its message is English, so only the field names are
# passed on; they are the payload keys the UI already knows.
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

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception(f"Unexpected error handling {request.method} {request.url.path}")
    return JSONResponse(status_code=500, content={"detail": "Erro interno do servidor."})


# Solver entry points, run off the event loop: CP-SAT blocks, so it must not
# hold it.

def solve_model_thread(
    data: Data,
    logger: ExecutionLogger,
    settings: SolveSettings,
    control: SolveControl | None = None,
    fixed: Mapping[int, int] | None = None,
) -> tuple[PDTFModel, SolutionReporter]:
    """Builds and solves the model, returning it beside its reporter."""
    model: PDTFModel = PDTFModel(data, logger, fixed)
    model.build()
    model.solve(settings, control=control)
    reporter: SolutionReporter = SolutionReporter(model)
    return model, reporter

def evaluate_solution_thread(
    data: Data,
    logger: ExecutionLogger,
    solution_df: pd.DataFrame,
) -> tuple[dict[str, Any], SolutionReporter]:
    """Scores one uploaded solution, returning its metrics and reporter."""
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
    """Benchmarks the uploaded solutions, returning the comparison tables."""
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    return evaluator.compare_solutions(solutions_dict)

def json_records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """One dict per row, with every blank as None.

    pandas stores a blank as NaN, which JSON has no spelling for: the
    response would fail to encode and the client would see a 500.
    """
    return df.astype(object).where(df.notna(), None).to_dict(orient="records")


def acquire_solver_slot(control: SolveControl) -> bool:
    """Waits for a solver slot, giving up if the job is aborted meanwhile.

    A plain acquire() would ignore an abort, and a lapsed watch lease, until a
    slot freed, and then take the slot for a client that is gone. A skip sent
    meanwhile is consumed and dropped: there is no stage to skip yet.

    Returns:
        True holding a slot, which the caller releases; False when the wait
        ended in an abort, holding nothing
    """
    while not solver_semaphore.acquire(timeout=PDTFModel.CONTROL_POLL_SECONDS):
        if control.command() == "ABORT":
            return False
    return True


def run_solver_job(
    job_id: str, data: Data, settings: SolveSettings, fixed: Mapping[int, int] | None = None
) -> None:
    """Runs one solve to completion in a background task.

    Records PENDING -> RUNNING -> COMPLETED/FAILED in Redis, which the UI polls
    through /solve/status/{job_id}, since a solve outlives a normal HTTP
    request. A failure of the solve is written to the job record, never
    raised; only a Redis failure while recording the outcome or cleaning up
    propagates, after the admission the /solve handler took is returned.

    Args:
        job_id: Redis key suffix the client polls with
        data: The validated instance to solve
        settings: Budget and relaxation factor per stage, plus the debug flag
        fixed: class id -> professor id, the classes pinned in the solution
            editor. None or empty solves with nothing pinned.
    """
    key = job_key(job_id)
    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    control = RedisSolveControl(job_id, redis_client, JOB_TTL_SECONDS)

    try:
        # The job reports RUNNING before it holds a slot, so a queued solve can
        # be aborted without waiting for its turn just to stop.
        redis_client.setex(
            key,
            JOB_TTL_SECONDS,
            json.dumps({"status": "RUNNING", "data": None, "error": None, "problems": []}),
        )
        if not acquire_solver_slot(control):
            raise ModelStateError("Run aborted before it started.", user_message=NOT_STARTED)

        try:
            # An abort can land between the last poll and the acquire. Checked
            # inside the try: the control can raise, and the slot must still go.
            if control.command() == "ABORT":
                raise ModelStateError(
                    "Run aborted before it started.", user_message=NOT_STARTED
                )
            model, reporter = solve_model_thread(data, logger, settings, control, fixed)
        finally:
            solver_semaphore.release()

        payload: dict[str, Any] = {
            "status": "COMPLETED",
            "data": {
                "status": model.final_status,
                "objective_statuses": model.stage_statuses,
                "stage_solutions": model.stage_solutions,
                "solver_time": f"{model.solver_total_time:.2f}s",
                "log": logger.lines(),
                "solution": reporter.solution(),
                "reports": reporter.reports(),
                "excluded_categories": sorted(data.excluded_categories),
            },
            "error": None,
        }
        redis_client.setex(key, JOB_TTL_SECONDS, json.dumps(payload))
        log.info(f"Job {job_id} finished successfully.")

    # The base class: a job has no status code to map onto, so every domain
    # failure reports through the record, DataValidationError included.
    except PDTFModelError as exc:
        log.warning(f"Job {job_id} failed with business error: {exc}")
        payload = {
            "status": "FAILED",
            "data": None,
            "error": exc.user_message,
            # The infeasibility core names professors, so a failed solve
            # carries jump targets.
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
        # The admission goes first: Redis can be the very thing that failed,
        # and six jobs ending that way would leave /solve answering 429.
        job_admission.release()
        # However the job ended, the bar is over: leaving the record behind
        # would have the status endpoint merge a stale one into a finished job.
        clear_progress(redis_client, job_id)
        redis_client.delete(control_key(job_id))
        redis_client.delete(watch_key(job_id))


# An exact version: nginx's CSP for /api/docs allows only this path, and an
# npm version cannot be republished with other contents.
SWAGGER_UI = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.33.3"


@app.get("/docs", include_in_schema=False)
async def docs(request: Request) -> HTMLResponse:
    """Serves Swagger UI, with the OpenAPI URL under the proxy's prefix."""
    return get_swagger_ui_html(
        openapi_url=request.scope.get("root_path", "").rstrip("/") + "/openapi.json",
        title=f"{app.title} - Swagger UI",
        swagger_js_url=f"{SWAGGER_UI}/swagger-ui-bundle.js",
        swagger_css_url=f"{SWAGGER_UI}/swagger-ui.css",
    )


@app.get("/")
async def root() -> dict[str, str]:
    """Names the API and what it does."""
    return {"message": f"Welcome to {app.title}", "description": f"{app.description}"}

# Sync on purpose: the ping blocks for up to the socket timeout while Redis is
# down, and a def handler runs on the threadpool instead of the event loop.
@app.get("/health")
def health() -> dict[str, str]:
    """Answers ok while the process is up and Redis answers.

    Raises:
        HTTPException: 503, Redis is unreachable, so no solve could be queued
            or polled. The UI shows the API as unavailable.
    """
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
    # Budgets are seconds the stage may spend; inf and nan are not JSON and
    # would break every later poll of the progress record.
    max_time_obj1: float = Query(DEFAULTS.max_time_obj1, gt=0, allow_inf_nan=False),
    max_time_obj2: float = Query(DEFAULTS.max_time_obj2, gt=0, allow_inf_nan=False),
    max_time_obj3: float = Query(DEFAULTS.max_time_obj3, gt=0, allow_inf_nan=False),
    max_time_obj4: float = Query(DEFAULTS.max_time_obj4, gt=0, allow_inf_nan=False),
    solver_debug_mode: bool = DEFAULTS.solver_debug_mode,
    # Fractions of a maximized optimum later stages must keep: above 1 they
    # demand more than the optimum and the next stage is INFEASIBLE.
    relax_obj1: float = Query(DEFAULTS.relax_obj1, ge=0, le=1, allow_inf_nan=False),
    relax_obj2: float = Query(DEFAULTS.relax_obj2, ge=0, le=1, allow_inf_nan=False),
    relax_obj3: int = Query(DEFAULTS.relax_obj3, ge=0),
    no_time_limit: bool = DEFAULTS.no_time_limit,
    # The solution editor's pins, in the solution CSV layout. Absent, the
    # solve is exactly the unpinned one.
    fixed: UploadFile | None = File(None),
) -> dict[str, Any]:
    """Queues a solve and returns immediately.

    A job with no time limit can outlive the hour-long record TTL, which the
    running solve renews on every heartbeat. It runs only while a client keeps
    polling: the lease seeded here has to be renewed or the job aborts itself.

    The pins are resolved here, before the job is admitted, so a bad one is
    a 422 rather than a job that fails.

    Returns:
        The job id and a PENDING status, with HTTP 202. Poll
        /solve/status/{job_id} for the result.

    Raises:
        HTTPException: 413, the pins file is larger than MAX_UPLOAD_BYTES;
            429, the solver slots and the queue behind them are all taken.
        DataValidationError: The pins file is unreadable (A1), or a pin names
            an unknown class or professor (A1), repeats a class (A2),
            contradicts a preassignment (PRE) or has W_cp = 0 (R2).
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
        # The job will never run, so its admission must not be held.
        job_admission.release()
        raise

    if fixed_classes:
        log.info(f"Job {job_id}: {len(fixed_classes)} class(es) fixed by the client.")
    background_tasks.add_task(run_solver_job, job_id, data, settings, fixed_classes)

    return {"job_id": job_id, "status": "PENDING"}


@app.get("/solve/status/{job_id}")
async def get_solve_status(job_id: str) -> dict[str, Any]:
    """Returns a job record: its status, its progress, and its data once done.

    `progress` is null until the solve starts publishing, which is also how the
    UI tells a queued job from a running one.

    Polling is also what keeps a running solve alive: stop, and it aborts
    rather than hold a solver slot for a client that is gone.

    Raises:
        HTTPException: 404, the job is unknown or its hour-long TTL expired.
    """
    raw_job = redis_client.get(job_key(job_id))
    if not raw_job:
        raise HTTPException(status_code=404, detail=JOB_NOT_FOUND)

    record: dict[str, Any] = json.loads(raw_job)
    # The worker deletes the lease when the job ends; renewing it then would
    # only leave a stray key behind for its TTL.
    if record.get("status") in ("PENDING", "RUNNING"):
        renew_watch(redis_client, job_id)
    record["progress"] = read_progress(redis_client, job_id)
    return record


def queue_command(job_id: str, command: str) -> dict[str, str]:
    """Queues a command for a job, if that job can still take one.

    Args:
        job_id: The job to command
        command: "SKIP" or "ABORT"

    Returns:
        The job id and ACCEPTED

    Raises:
        HTTPException: 404 when the job is unknown or expired, 409 when it has
            already finished
    """
    raw_job = redis_client.get(job_key(job_id))
    if not raw_job:
        raise HTTPException(status_code=404, detail=JOB_NOT_FOUND)

    status: str = json.loads(raw_job).get("status", "")
    if status not in ("PENDING", "RUNNING"):
        raise HTTPException(
            status_code=409,
            detail="Esta execução já terminou e não aceita mais comandos.",
        )

    request_command(redis_client, job_id, command, JOB_TTL_SECONDS)
    renew_watch(redis_client, job_id)
    log.info(f"Job {job_id}: {command} requested.")
    return {"job_id": job_id, "status": "ACCEPTED"}


@app.post("/solve/{job_id}/skip", status_code=202)
async def skip_objective(job_id: str) -> dict[str, str]:
    """Ends the objective now running, keeping its best solution."""
    return queue_command(job_id, "SKIP")


@app.post("/solve/{job_id}/abort", status_code=202)
async def abort_run(job_id: str) -> dict[str, str]:
    """Stops the run, keeping whatever solution it has found."""
    return queue_command(job_id, "ABORT")


@app.post("/solve/{job_id}/watch", status_code=202)
async def watch_run(job_id: str) -> dict[str, str]:
    """Renews the lease that keeps a running solve from aborting itself.

    Polling for the result renews it too; this is for a client that has the UI
    open on another page and so has stopped polling.

    Raises:
        HTTPException: 404, the job is unknown or its hour-long TTL expired.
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
    """Scores one uploaded solution against the base sheets.

    Returns:
        The objective metrics, the run log and the four report tables
    """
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
        "reports": reporter.reports(),
        "excluded_categories": sorted(data.excluded_categories),
    }

@app.post("/edit/context")
async def get_edit_context(data: Data = Depends(build_data)) -> dict[str, Any]:
    """Describes the instance for the solution editor.

    Takes the same base sheets and limits as /solve. Cheap, so it answers
    in-request with no solver slot.

    Returns:
        The professors with their resolved bounds and the classes with their
        positive weights; see edit_context()
    """
    log.info("/edit/context request received.")
    return edit_context(data)

@app.post("/compare")
async def compare(
    data: Data = Depends(build_data),
    solutions: list[UploadFile] = File(...),
) -> dict[str, Any]:
    """Benchmarks two or more solutions side by side.

    Each file is named after itself, minus the extension.

    Returns:
        The global and per-professor comparison tables, plus the run log

    Raises:
        HTTPException: 400, fewer than two files were uploaded, more than
            SolutionEvaluator.MAX_COMPARED_SOLUTIONS, or two share a name.
    """
    log.info(f"/compare request received. Evaluating {len(solutions)} solution files.")

    if len(solutions) < 2:
        raise HTTPException(
            status_code=400,
            detail="Envie ao menos 2 arquivos de solução para compará-los.",
        )

    # Before the files are read, so too many uploads is reported as such rather
    # than as whatever the sixth file happens to be wrong about.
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
        # The label is the column header of the comparison, so two files that
        # differ only in extension would silently overwrite each other.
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
