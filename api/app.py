import asyncio
import logging
import os
from contextlib import asynccontextmanager
from io import BytesIO
from typing import Any, AsyncGenerator

import pandas as pd
import uvicorn
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.api_deps import build_data
from src.config import DEFAULTS
from src.data import Data
from src.model import SolutionEvaluator, SolutionReporter, TCCModel
from src.utils.exceptions import DataValidationError, ModelInfeasibleError, ModelStateError, SolverTimeLimitError
from src.utils.logger import ExecutionLogger

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log: logging.Logger = logging.getLogger("tcc_api")

origins: list[str] = os.getenv("ALLOWED_ORIGINS", "").split(",")
solver_semaphore: asyncio.Semaphore = asyncio.Semaphore(2)

@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    log.info(f"{app.title} v{app.version} starting. Allowed origins: {origins}")
    yield
    log.info(f"{app.title} shut down successfully.")


app: FastAPI = FastAPI(
    title="TCC API",
    description="Optimization system for discipline assignments using CP-SAT from OR-Tools.",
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

# Exception handlers. Response shapes are a contract with the UI (see
# ui/src/types/solver.ts) -- don't change them without updating every reader of
# `errorPayload.detail`.

@app.exception_handler(DataValidationError)
async def data_validation_error_handler(request: Request, exc: DataValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "detail": {
                "message": "Base structural data validation failed",
                "errors": exc.errors,
            }
        },
    )

@app.exception_handler(ModelInfeasibleError)
async def model_infeasible_error_handler(request: Request, exc: ModelInfeasibleError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": str(exc)})

@app.exception_handler(ModelStateError)
async def model_state_error_handler(request: Request, exc: ModelStateError) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": str(exc)})

@app.exception_handler(SolverTimeLimitError)
async def solver_time_limit_error_handler(request: Request, exc: SolverTimeLimitError) -> JSONResponse:
    log.warning(f"Solver timed out: {exc}")
    return JSONResponse(status_code=408, content={"detail": str(exc)})

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception(f"Unexpected error handling {request.method} {request.url.path}")
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})

# Thread worker functions

def solve_model_thread(
    data: Data,
    logger: ExecutionLogger,
    solver_max_time: float,
    solver_debug_mode: bool,
    loosen_obj1: float,
    loosen_obj2: float,
    loosen_obj3: int,
) -> tuple[TCCModel, SolutionReporter]:
    model: TCCModel = TCCModel(data, logger)
    model.build()
    model.solve(
        solver_max_time=solver_max_time,
        solver_debug_mode=solver_debug_mode,
        loosen_obj1=loosen_obj1,
        loosen_obj2=loosen_obj2,
        loosen_obj3=loosen_obj3,
    )
    reporter: SolutionReporter = SolutionReporter(model)
    return model, reporter

def evaluate_solution_thread(
    data: Data,
    logger: ExecutionLogger,
    solution_df: pd.DataFrame,
) -> tuple[dict[str, Any], SolutionReporter]:
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    metrics: dict[str, Any] = evaluator.evaluate_solution(solution_df)
    assert evaluator.last_eval_model is not None
    reporter: SolutionReporter = SolutionReporter(evaluator.last_eval_model)
    return metrics, reporter

def compare_solutions_thread(
    data: Data,
    logger: ExecutionLogger,
    solutions_dict: dict[str, pd.DataFrame],
) -> dict[str, pd.DataFrame]:
    """Runs the multi-solution benchmarking pipeline in a separate thread."""
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    return evaluator.compare_solutions(solutions_dict)

# Endpoints

@app.get("/")
async def root() -> dict[str, str]:
    return {"message": f"Welcome to {app.title}", "description": f"{app.description}"}

@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}

@app.post("/solve")
async def solve(
    data: Data = Depends(build_data),
    solver_max_time: float = DEFAULTS.solver_max_time,
    solver_debug_mode: bool = DEFAULTS.solver_debug_mode,
    loosen_obj1: float = DEFAULTS.loosen_obj1,
    loosen_obj2: float = DEFAULTS.loosen_obj2,
    loosen_obj3: int = DEFAULTS.loosen_obj3,
) -> dict[str, Any]:
    log.info(
        f"/solve request received (solver_max_time={solver_max_time}s, "
        f"solver_debug_mode={solver_debug_mode})"
    )

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    async with solver_semaphore:
        model: TCCModel
        reporter: SolutionReporter
        model, reporter = await asyncio.to_thread(
            solve_model_thread,
            data,
            logger,
            solver_max_time,
            solver_debug_mode,
            loosen_obj1,
            loosen_obj2,
            loosen_obj3,
        )

    return {
        "status": model.final_status,
        "solver_time": f"{model.solver_total_time:.2f}s",
        "log": logger.lines(),
        "solution": reporter.solution(),
        "reports": reporter.reports(),
    }

@app.post("/evaluate")
async def evaluate(
    data: Data = Depends(build_data),
    solution: UploadFile = File(...),
) -> dict[str, Any]:
    log.info("/evaluate request received.")

    sol_bytes: bytes = await solution.read()
    solution_df: pd.DataFrame = pd.read_csv(BytesIO(sol_bytes))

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
    }

@app.post("/compare")
async def compare(
    data: Data = Depends(build_data),
    solutions: list[UploadFile] = File(...),
) -> dict[str, Any]:
    """Benchmarks multiple historical or alternative solutions side-by-side."""
    log.info(f"/compare request received. Evaluating {len(solutions)} solution files.")

    if len(solutions) < 2:
        raise HTTPException(
            status_code=400,
            detail="You must upload at least 2 solution files to perform a comparison.",
        )

    solutions_dict: dict[str, pd.DataFrame] = {}
    for sol_file in solutions:
        filename: str = sol_file.filename or "Unnamed_Solution"
        label: str = os.path.splitext(filename)[0]
        file_bytes: bytes = await sol_file.read()
        solutions_dict[label] = pd.read_csv(BytesIO(file_bytes))

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()

    comparison_dfs: dict[str, pd.DataFrame] = await asyncio.to_thread(
        compare_solutions_thread, data, logger, solutions_dict
    )

    return {
        "status": "COMPARED",
        "log": logger.lines(),
        "global_comparison": comparison_dfs["global_comparison"].to_dict(
            orient="records"
        ),
        "professors_comparison": comparison_dfs["professors_comparison"].to_dict(
            orient="records"
        ),
    }

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
