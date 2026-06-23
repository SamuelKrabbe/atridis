from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from typing import Any
from io import BytesIO
import pandas as pd
import logging
import uvicorn
import asyncio
import os

from src.utils.exceptions import DataValidationError, ModelStateError
from src.utils.logger import ExecutionLogger
from src.data.loader import DataLoader
from src.model import TCCModel
from src.data import Data

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger("tcc_api")

origins = os.getenv("ALLOWED_ORIGINS", "").split(",")
solver_semaphore = asyncio.Semaphore(2)

@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info(f"{app.title} v{app.version} starting. Allowed origins: {origins}")
    yield
    log.info(f"{app.title} is shutting down cleanly.")

app: FastAPI = FastAPI(
    title="My TCC API",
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

def solve_model(data: Data, logger: ExecutionLogger, solver_max_time: float, debug: bool) -> TCCModel:
    model = TCCModel(data, logger)
    model.build()
    model.solve(solver_max_time=solver_max_time, debug_mode=debug)
    return model

@app.get("/")
async def root() -> dict[str, str]:
    return {
        "message": f"Welcome to {app.title}",
        "description": f"{app.description}"
    }

@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}

@app.post("/solve")
async def solve(
    solver_max_time: float = float(os.getenv("SOLVER_MAX_TIME", 60.0)),
    debug: bool = False,

    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    can_teach_bin_matrix: UploadFile = File(...),
) -> dict[str, Any]:
    log.info(f"Received /solve request (solver_max_time={solver_max_time}s, debug={debug})")

    try:
        (
            professors_bytes,
            disciplines_bytes,
            classes_bytes,
            preferences_bytes,
            can_teach_bytes,
        ) = await asyncio.gather(
            professors.read(),
            disciplines.read(),
            classes.read(),
            preferences.read(),
            can_teach_bin_matrix.read(),
        )
        professors_df = pd.read_csv(BytesIO(professors_bytes))
        disciplines_df = pd.read_csv(BytesIO(disciplines_bytes))
        classes_df = pd.read_csv(BytesIO(classes_bytes))
        preferences_df = pd.read_csv(BytesIO(preferences_bytes))
        can_teach_df = pd.read_csv(
            BytesIO(can_teach_bytes),
            index_col=0,
        )

        loader = DataLoader(
            professors=professors_df,
            disciplines=disciplines_df,
            classes=classes_df,
            preferences=preferences_df,
            can_teach=can_teach_df,
        )
        data = Data(loader)
        log.info("Input parsed. Waiting for solver slot...")

        logger: ExecutionLogger = ExecutionLogger()
        logger.start()
        async with solver_semaphore:
            log.info("Solver slot acquired. Solving...")
            model = await asyncio.to_thread(solve_model, data, logger, solver_max_time, debug)

        log.info(f"Solve finished: status={model.final_status}, solver_time={model.total_solver_time:.2f}s")

        return {
            "status": model.final_status,
            "solver_time": f"{model.total_solver_time:.2f}s",
            "log": logger.lines(),
            "solution": model.solution(),
            "reports": model.reports()
        }

    except DataValidationError as e:
        log.warning(f"Data validation failed ({len(e.errors)} issue(s)): {e.errors}")
        raise HTTPException(
            status_code=422,
            detail={
                "message": f"Found {len(e.errors)} issue(s) in the uploaded data",
                "errors": e.errors,
            },
        ) from e

    except ModelStateError as e:
        log.error(f"Model state error: {e}")
        raise HTTPException(status_code=409, detail=str(e)) from e

    except Exception:
        log.exception("Unexpected error while processing /solve request")
        raise HTTPException(status_code=500, detail="Internal server error.")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
