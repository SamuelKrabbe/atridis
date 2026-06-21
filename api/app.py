from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from typing import Any, Literal
from io import BytesIO
import pandas as pd
import traceback
import uvicorn
import asyncio
import os

from src.data.exceptions import DataValidationError
from src.data.loader import DataLoader
from src.data import Data
from src.model import TCCModel

app: FastAPI = FastAPI(
    title="My TCC API",
    description="Optimization system for discipline assignments using CP-SAT from OR-Tools.",
    version="1.0",
)

origins = os.getenv("ALLOWED_ORIGINS", "").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

solver_semaphore = asyncio.Semaphore(2)

def solve_model(data: Data, solver_max_time: float, debug: bool) -> TCCModel:
    model = TCCModel(data)
    model.build()
    model.solve(solver_maximum_time=solver_max_time, debug_mode=debug)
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
    output: Literal["csv", "json"] = "csv",
    solver_max_time: float = float(os.getenv("SOLVER_MAX_TIME", 60.0)),
    debug: bool = False,
    
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    can_teach_bin_matrix: UploadFile = File(...),
) -> dict[str, Any]:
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

        async with solver_semaphore:
            model = await asyncio.to_thread(solve_model, data, solver_max_time, debug)

        return {
            "status": model.final_status,
            "solver_time": f"{model.total_solver_time:.2f}s",
            "log": model.execution_log(),
            "solution": model.solution(output),
            "reports": model.reports(output)
        }

    except DataValidationError as e:
        raise HTTPException(
            status_code=422,
            detail={
                "message": f"Found {len(e.errors)} issue(s) in the uploaded data",
                "errors": e.errors,
            },
        ) from e

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e)) from e

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
