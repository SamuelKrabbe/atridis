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
    log.info(f"{app.title} v{app.version} iniciando. Origens permitidas: {origins}")
    yield
    log.info(f"{app.title} foi encerrada corretamente.")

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
    default_ch_exc_max: float = 4.0,
    default_delta_max: float = 4.0,
    default_rep_max_disc: int = 2,
    default_rep_max_pds: int = 2,

    professores: UploadFile = File(...),
    disciplinas: UploadFile = File(...),
    turmas: UploadFile = File(...),
    preferencias: UploadFile = File(...),
    pode_lecionar: UploadFile = File(...),
) -> dict[str, Any]:
    log.info(
        f"Requisição recebida em /solve "
        f"(tempo max do solver={solver_max_time}s, debug={debug})"
    )

    try:
        (
            professores_bytes,
            disciplinas_bytes,
            turmas_bytes,
            preferencias_bytes,
            pode_lecionar_bytes,
        ) = await asyncio.gather(
            professores.read(),
            disciplinas.read(),
            turmas.read(),
            preferencias.read(),
            pode_lecionar.read(),
        )
        professores_df: pd.DataFrame = pd.read_csv(BytesIO(professores_bytes))
        disciplinas_df: pd.DataFrame = pd.read_csv(BytesIO(disciplinas_bytes))
        turmas_df: pd.DataFrame = pd.read_csv(BytesIO(turmas_bytes))
        preferencias_df: pd.DataFrame = pd.read_csv(BytesIO(preferencias_bytes))
        pode_lecionar_df: pd.DataFrame = pd.read_csv(
            BytesIO(pode_lecionar_bytes),
            index_col=0,
        )

        loader: DataLoader = DataLoader(
            default_ch_exc_max=default_ch_exc_max,
            default_delta_max=default_delta_max,
            default_rep_max_disc=default_rep_max_disc,
            default_rep_max_pds=default_rep_max_pds,

            professores=professores_df,
            disciplinas=disciplinas_df,
            turmas=turmas_df,
            preferencias=preferencias_df,
            pode_lecionar=pode_lecionar_df,
        )
        data: Data = Data(loader)
        log.info("Dados carregados com sucesso. Aguardando vaga para execução do solver...")

        logger: ExecutionLogger = ExecutionLogger()
        logger.start()

        async with solver_semaphore:
            log.info("Vaga obtida. Iniciando resolução do modelo...")
            model = await asyncio.to_thread(
                solve_model,
                data,
                logger,
                solver_max_time,
                debug,
            )

        log.info(
            f"Resolução concluída: "
            f"status={model.final_status}, "
            f"tempo={model.total_solver_time:.2f}s"
        )

        return {
            "status": model.final_status,
            "solver_time": f"{model.total_solver_time:.2f}s",
            "log": logger.lines(),
            "solution": model.solution(),
            "reports": model.reports()
        }

    except DataValidationError as e:
        log.warning(
            f"Falha na validação dos dados "
            f"({len(e.errors)} problema(s)): {e.errors}"
        )
        raise HTTPException(
            status_code=422,
            detail={
                "message": (
                    f"Foram encontrados {len(e.errors)} problema(s) "
                    f"nos arquivos enviados"
                ),
                "errors": e.errors,
            },
        ) from e

    except ModelStateError as e:
        log.error(f"Erro de estado do modelo: {e}")
        raise HTTPException(
            status_code=409,
            detail=str(e),
        ) from e

    except Exception:
        log.exception(
            "Erro inesperado durante o processamento da requisição /solve"
        )
        raise HTTPException(
            status_code=500,
            detail="Erro interno do servidor.",
        )

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
