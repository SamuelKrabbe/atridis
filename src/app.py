from fastapi import FastAPI
from pathlib import Path
import uvicorn

from src.model import TCCModel
from src.data import Data

BASE_DIR: Path = Path(__file__).resolve().parent.parent
DATA_DIR: Path = BASE_DIR / "data" / "raw"

app: FastAPI = FastAPI(
    title="My TCC API",
    description="an API created to solve the problem of distributing classes among teachers",
    version="1.0",
)

@app.get("/")
async def root() -> dict:
    return {"message": f"Wellcome to {app.title}, {app.description}"}

@app.get("/solve")
async def solve() -> dict:
    data: Data = Data(DATA_DIR)

    model: TCCModel = TCCModel(data)
    model.build()
    model.solve()

    return {
        "status": "solved",
        "solution": model.solution()
    }

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8080)

