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

def solve_model(
        data: Data, 
        logger: ExecutionLogger, 
        solver_max_time: float, 
        solver_debug_mode: bool,
        loosen_obj1: float,
        loosen_obj2: float,
        loosen_obj3: int
        ) -> TCCModel:
    model = TCCModel(data, logger)
    model.build()
    model.solve(
            solver_max_time=solver_max_time, 
            solver_debug_mode=solver_debug_mode,
            loosen_obj1=loosen_obj1,
            loosen_obj2=loosen_obj2,
            loosen_obj3=loosen_obj3
            )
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
    sections: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
) -> dict[str, Any]:
    log.info(
        f"/solve request received "
        f"(solver_max_time={solver_max_time}s, solver_debug_mode={solver_debug_mode})"
    )

    try:
        (
            profs_bytes,
            discs_bytes,
            sections_bytes,
            prefs_bytes,
            eligibility_bytes,
        ) = await asyncio.gather(
            professors.read(),
            disciplines.read(),
            sections.read(),
            preferences.read(),
            eligibility.read(),
        )
        profs_df: pd.DataFrame = pd.read_csv(BytesIO(profs_bytes))
        discs_df: pd.DataFrame = pd.read_csv(BytesIO(discs_bytes))
        sections_df: pd.DataFrame = pd.read_csv(BytesIO(sections_bytes))
        prefs_df: pd.DataFrame = pd.read_csv(BytesIO(prefs_bytes))
        eligibility_df: pd.DataFrame = pd.read_csv(
            BytesIO(eligibility_bytes),
            index_col=0,
        )

        loader: DataLoader = DataLoader(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,

            profs=profs_df,
            discs=discs_df,
            sections=sections_df,
            prefs=prefs_df,
            eligibility=eligibility_df,
        )
        data: Data = Data(loader)
        log.info("Input data loaded successfully. Waiting for an available solver slot...")

        logger: ExecutionLogger = ExecutionLogger()
        logger.start()

        async with solver_semaphore:
            log.info("Solver slot acquired. Starting solver...")
            model = await asyncio.to_thread(
                solve_model,
                data,
                logger,
                solver_max_time,
                solver_debug_mode,
                loosen_obj1,
                loosen_obj2,
                loosen_obj3
                )

        log.info(
            f"Solver finished: "
            f"status={model.final_status}, "
            f"time={model.solver_total_time:.2f}s"
        )

        return {
            "status": model.final_status,
            "solver_time": f"{model.solver_total_time:.2f}s",
            "log": logger.lines(),
            "solution": model.solution(),
            "reports": model.reports()
        }

    except DataValidationError as e:
        log.warning(
            f"Input data validation failed "
            f"({len(e.errors)} issue(s)): {e.errors}"
        )
        raise HTTPException(
            status_code=422,
            detail={
                "message": (
                    f"Found {len(e.errors)} issue(s) "
                    f"in the uploaded files."
                ),
                "errors": e.errors,
            }
        ) from e

    except ModelStateError as e:
        log.error(f"Model state error: {e}")
        raise HTTPException(
            status_code=409,
            detail=str(e),
        ) from e

    except Exception:
        log.exception(
            "Unexpected error while processing the /solve request."
        )
        raise HTTPException(
            status_code=500,
            detail="Internal server error."
        )

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)

