import asyncio
from io import BytesIO

import pandas as pd
from fastapi import File, UploadFile

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader


async def build_data(
    default_max_TO: float = DEFAULTS.max_TO,
    default_max_DELTA: float = DEFAULTS.max_DELTA,
    default_max_DR: int = DEFAULTS.max_DR,
    default_max_PDS: int = DEFAULTS.max_PDS,
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
) -> Data:
    """
    Shared FastAPI dependency for /solve, /evaluate, /compare: reads the 5 base CSV
    uploads, builds a DataLoader, and returns a validated Data instance. Any
    DataValidationError raised here is caught by app.py's exception handler.
    """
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
    return Data(loader)
