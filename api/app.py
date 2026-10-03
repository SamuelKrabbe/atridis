"""HTTP surface: upload the sheets, solve, evaluate or compare, read a job"""
import asyncio
import json
import logging
import os
import threading
import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Any

import pandas as pd
import redis
import uvicorn
from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.api_deps import build_data, read_uploaded_csv
from src.config import DEFAULTS, SolveSettings, build_solve_settings
from src.data import Data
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

origins: list[str] = os.getenv("ALLOWED_ORIGINS", "").split(",")
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")

redis_client = redis.from_url(REDIS_URL, decode_responses=True)

# A solve pins a CPU for its whole time budget, so only two run at once.
solver_semaphore = threading.Semaphore(2)

# How long a finished job stays readable in Redis before expiring (1 hour)
JOB_TTL_SECONDS = 3600

JOB_NOT_FOUND = "Execução não encontrada: ela não existe ou expirou."
NOT_STARTED = "A execução foi interrompida antes de começar."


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

    log.info(f"{app.title} v{app.version} starting. Allowed origins: {origins}")
    yield
    log.info(f"{app.title} shut down successfully.")


app: FastAPI = FastAPI(
    title="ATRIDIS API",
    description=(
        "ATRIDIS (Atribuição de Disciplinas) - optimization system for discipline "
        "assignments using CP-SAT from OR-Tools."
    ),
    version="1.0",
    lifespan=lifespan,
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
) -> tuple[PDTFModel, SolutionReporter]:
    """Builds and solves the model, returning it beside its reporter."""
    model: PDTFModel = PDTFModel(data, logger)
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



def run_solver_job(job_id: str, data: Data, settings: SolveSettings) -> None:
    """Runs one solve to completion in a background task.

    Records PENDING -> RUNNING -> COMPLETED/FAILED in Redis, which the UI polls
    through /solve/status/{job_id}, since a solve outlives a normal HTTP
    request. Never raises: a failure is written to the job record instead.

    Args:
        job_id: Redis key suffix the client polls with
        data: The validated instance to solve
        settings: Budget and relaxation factor per stage, plus the debug flag
    """
    key = job_key(job_id)
    redis_client.setex(
        key,
        JOB_TTL_SECONDS,
        json.dumps({"status": "RUNNING", "data": None, "error": None, "problems": []}),
    )

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    control = RedisSolveControl(job_id, redis_client, JOB_TTL_SECONDS)

    try:
        # The job reports RUNNING before it holds a slot, so a queued solve can
        # be aborted without waiting for its turn just to stop.
        if control.command() == "ABORT":
            raise ModelStateError("Run aborted before it started.", user_message=NOT_STARTED)

        with solver_semaphore:
            if control.command() == "ABORT":
                raise ModelStateError("Run aborted before it started.", user_message=NOT_STARTED)

            model, reporter = solve_model_thread(data, logger, settings, control)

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
        # However the job ended, the bar is over: leaving the record behind
        # would have the status endpoint merge a stale one into a finished job.
        clear_progress(redis_client, job_id)
        redis_client.delete(control_key(job_id))
        redis_client.delete(watch_key(job_id))


@app.get("/")
async def root() -> dict[str, str]:
    """Names the API and what it does."""
    return {"message": f"Welcome to {app.title}", "description": f"{app.description}"}

@app.get("/health")
async def health() -> dict[str, str]:
    """Answers ok while the process is up, without touching Redis."""
    return {"status": "ok"}

@app.post("/solve", status_code=202)
async def solve(
    background_tasks: BackgroundTasks,
    data: Data = Depends(build_data),
    max_time_obj1: float = DEFAULTS.max_time_obj1,
    max_time_obj2: float = DEFAULTS.max_time_obj2,
    max_time_obj3: float = DEFAULTS.max_time_obj3,
    max_time_obj4: float = DEFAULTS.max_time_obj4,
    solver_debug_mode: bool = DEFAULTS.solver_debug_mode,
    relax_obj1: float = DEFAULTS.relax_obj1,
    relax_obj2: float = DEFAULTS.relax_obj2,
    relax_obj3: int = DEFAULTS.relax_obj3,
    no_time_limit: bool = DEFAULTS.no_time_limit,
) -> dict[str, Any]:
    """Queues a solve and returns immediately.

    A job with no time limit can outlive the hour-long record TTL, which the
    running solve renews on every heartbeat. It runs only while a client keeps
    polling: the lease seeded here has to be renewed or the job aborts itself.

    Returns:
        The job id and a PENDING status, with HTTP 202. Poll
        /solve/status/{job_id} for the result.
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

    job_id = str(uuid.uuid4())
    log.info(
        f"/solve request received -> Queued job {job_id} "
        f"(budgets={'none' if settings.no_time_limit else [s.budget for s in settings.stages]}, "
        f"solver_debug_mode={settings.debug})"
    )

    redis_client.setex(
        job_key(job_id),
        JOB_TTL_SECONDS,
        json.dumps({"status": "PENDING", "data": None, "error": None, "problems": []}),
    )
    renew_watch(redis_client, job_id)

    background_tasks.add_task(run_solver_job, job_id, data, settings)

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

    renew_watch(redis_client, job_id)
    record: dict[str, Any] = json.loads(raw_job)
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

    sol_bytes: bytes = await solution.read()
    solution_df: pd.DataFrame = read_uploaded_csv(
        sol_bytes, solution.filename or "solution"
    )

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
        HTTPException: 400, fewer than two files were uploaded, or more than
            SolutionEvaluator.MAX_COMPARED_SOLUTIONS.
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
        filename: str = sol_file.filename or "Unnamed_Solution"
        label: str = os.path.splitext(filename)[0]
        file_bytes: bytes = await sol_file.read()
        solutions_dict[label] = read_uploaded_csv(file_bytes, filename)

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    comparison_dfs: dict[str, pd.DataFrame] = await asyncio.to_thread(
        compare_solutions_thread, data, logger, solutions_dict
    )

    return {
        "status": "COMPARED",
        "log": logger.lines(),
        "excluded_categories": sorted(data.excluded_categories),
        "global_comparison": comparison_dfs["global_comparison"].to_dict(
            orient="records"
        ),
        "professors_comparison": comparison_dfs["professors_comparison"].to_dict(
            orient="records"
        ),
    }

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
