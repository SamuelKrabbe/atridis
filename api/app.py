import asyncio
import logging
import os
from contextlib import asynccontextmanager
from io import BytesIO
from typing import Any, AsyncGenerator

import pandas as pd
import uvicorn
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from src.data import Data
from src.data.loader import DataLoader
from src.model import SolutionEvaluator, SolutionReporter, TCCModel
from src.utils.exceptions import DataValidationError, ModelInfeasibleError, ModelStateError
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

# === THREAD WORKER FUNCTIONS ===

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
    reporter: SolutionReporter = SolutionReporter(evaluator._last_eval_model)
    return metrics, reporter

def compare_solutions_thread(
    data: Data,
    logger: ExecutionLogger,
    solutions_dict: dict[str, pd.DataFrame],
) -> dict[str, pd.DataFrame]:
    """Runs the multi-solution benchmarking pipeline in a separate thread."""
    evaluator: SolutionEvaluator = SolutionEvaluator(data, logger)
    return evaluator.compare_solutions(solutions_dict)

# === ENDPOINTS ===

@app.get("/")
async def root() -> dict[str, str]:
    return {"message": f"Welcome to {app.title}", "description": f"{app.description}"}

@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}

@app.post("/solve")
async def solve(
    solver_max_time: float = 70.0,
    solver_debug_mode: bool = False,
    default_max_TO: float = 4.0,
    default_max_DELTA: float = 4.0,
    default_max_DR: int = 2,
    default_max_PDS: int = 2,
    loosen_obj1: float = 0.99,
    loosen_obj2: float = 1.05,
    loosen_obj3: int = 2,
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
) -> dict[str, Any]:
    log.info(
        f"/solve request received (solver_max_time={solver_max_time}s, "
        f"solver_debug_mode={solver_debug_mode})"
    )

    try:
        profs_bytes: bytes
        discs_bytes: bytes
        classes_bytes: bytes
        prefs_bytes: bytes
        eligibility_bytes: bytes
        (
            profs_bytes,
            discs_bytes,
            classes_bytes,
            prefs_bytes,
            eligibility_bytes,
        ) = await asyncio.gather(
            professors.read(),
            disciplines.read(),
            classes.read(),
            preferences.read(),
            eligibility.read(),
        )
        profs_df: pd.DataFrame = pd.read_csv(BytesIO(profs_bytes))
        discs_df: pd.DataFrame = pd.read_csv(BytesIO(discs_bytes))
        classes_df: pd.DataFrame = pd.read_csv(BytesIO(classes_bytes))
        prefs_df: pd.DataFrame = pd.read_csv(BytesIO(prefs_bytes))
        eligibility_df: pd.DataFrame = pd.read_csv(
            BytesIO(eligibility_bytes), index_col=0
        )

        loader: DataLoader = DataLoader(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,
            profs=profs_df,
            discs=discs_df,
            classes=classes_df,
            prefs=prefs_df,
            eligibility=eligibility_df,
        )
        data: Data = Data(loader)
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

    except DataValidationError as e:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "Base structural data validation failed",
                "errors": e.errors,
            },
        ) from e

    except ModelInfeasibleError as e:
        raise HTTPException( status_code=422, detail=str(e)) from e

    except ModelStateError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e

    except Exception as e:
        log.exception("Unexpected error in /solve")
        raise HTTPException(
            status_code=500, detail="Internal server error."
        ) from e

@app.post("/evaluate")
async def evaluate(
    default_max_TO: float = 4.0,
    default_max_DELTA: float = 4.0,
    default_max_DR: int = 2,
    default_max_PDS: int = 2,
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
    solution: UploadFile = File(...),
) -> dict[str, Any]:
    log.info("/evaluate request received.")

    try:
        profs_bytes: bytes
        discs_bytes: bytes
        classes_bytes: bytes
        prefs_bytes: bytes
        eligibility_bytes: bytes
        sol_bytes: bytes
        (
            profs_bytes,
            discs_bytes,
            classes_bytes,
            prefs_bytes,
            eligibility_bytes,
            sol_bytes,
        ) = await asyncio.gather(
            professors.read(),
            disciplines.read(),
            classes.read(),
            preferences.read(),
            eligibility.read(),
            solution.read(),
        )
        profs_df: pd.DataFrame = pd.read_csv(BytesIO(profs_bytes))
        discs_df: pd.DataFrame = pd.read_csv(BytesIO(discs_bytes))
        classes_df: pd.DataFrame = pd.read_csv(BytesIO(classes_bytes))
        prefs_df: pd.DataFrame = pd.read_csv(BytesIO(prefs_bytes))
        eligibility_df: pd.DataFrame = pd.read_csv(
            BytesIO(eligibility_bytes), index_col=0
        )
        solution_df: pd.DataFrame = pd.read_csv(BytesIO(sol_bytes))

        loader: DataLoader = DataLoader(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,
            profs=profs_df,
            discs=discs_df,
            classes=classes_df,
            prefs=prefs_df,
            eligibility=eligibility_df,
        )
        data: Data = Data(loader)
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

    except DataValidationError as e:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "Base structural data validation failed",
                "errors": e.errors,
            },
        ) from e

    except ModelInfeasibleError as e:
        raise HTTPException( status_code=422, detail=str(e)) from e

    except ModelStateError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e

    except Exception as e:
        log.exception("Unexpected error in /evaluate")
        raise HTTPException(
            status_code=500, detail="Internal server error."
        ) from e

@app.post("/compare")
async def compare(
    default_max_TO: float = 4.0,
    default_max_DELTA: float = 4.0,
    default_max_DR: int = 2,
    default_max_PDS: int = 2,
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
    solutions: list[UploadFile] = File(...),
) -> dict[str, Any]:
    """Benchmarks multiple historical or alternative solutions side-by-side."""
    log.info(f"/compare request received. Evaluating {len(solutions)} solution files.")

    if len(solutions) < 2:
        raise HTTPException(
            status_code=400,
            detail="You must upload at least 2 solution files to perform a comparison.",
        )

    try:
        profs_bytes: bytes
        discs_bytes: bytes
        classes_bytes: bytes
        prefs_bytes: bytes
        eligibility_bytes: bytes
        (
            profs_bytes,
            discs_bytes,
            classes_bytes,
            prefs_bytes,
            eligibility_bytes,
        ) = await asyncio.gather(
            professors.read(),
            disciplines.read(),
            classes.read(),
            preferences.read(),
            eligibility.read(),
        )

        loader: DataLoader = DataLoader(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,
            profs=pd.read_csv(BytesIO(profs_bytes)),
            discs=pd.read_csv(BytesIO(discs_bytes)),
            classes=pd.read_csv(BytesIO(classes_bytes)),
            prefs=pd.read_csv(BytesIO(prefs_bytes)),
            eligibility=pd.read_csv(BytesIO(eligibility_bytes), index_col=0),
        )
        data: Data = Data(loader)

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

    except DataValidationError as e:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "Base structural data validation failed",
                "errors": e.errors,
            },
        ) from e

    except ModelInfeasibleError as e:
        raise HTTPException( status_code=422, detail=str(e)) from e

    except ModelStateError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e

    except Exception as e:
        log.exception("Unexpected error while running /compare request.")
        raise HTTPException(
            status_code=500, detail="Internal server error."
        ) from e

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
