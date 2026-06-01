from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path
import uvicorn

from src.model import TCCModel
from src.data import Data

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data" / "raw"

app: FastAPI = FastAPI(
    title="My TCC API",
    description="Optimization system for discipline assignments using CP-SAT from OR-Tools.",
    version="1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins="http://localhost:5173",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}

@app.get("/")
async def root() -> dict:
    return {"message": f"Wellcome to {app.title}, {app.description}"}

@app.post("/solve")
async def solve() -> dict:
    data: Data = Data(DATA_DIR)

    model: TCCModel = TCCModel(data)
    model.build()
    model.solve()

    return {
        "final_status": model.final_status(),
        "solution": model.solution()
    }

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)

