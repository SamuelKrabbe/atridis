import asyncio
from io import BytesIO

import pandas as pd
from fastapi import File, UploadFile

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError


def read_uploaded_csv(raw: bytes, label: str, index_col: int | None = None) -> pd.DataFrame:
    """
    Parses one uploaded CSV, converting an empty or unreadable upload into a
    DataValidationError so the caller gets a 422 naming the sheet instead of a 500.
    """
    if not raw.strip():
        raise DataValidationError(
            [f"No {label} data was sent: the '{label}' file is empty."]
        )

    try:
        return pd.read_csv(BytesIO(raw), index_col=index_col)
    except pd.errors.EmptyDataError as exc:
        raise DataValidationError(
            [f"No {label} data was sent: the '{label}' file has no rows."]
        ) from exc
    except pd.errors.ParserError as exc:
        raise DataValidationError(
            [f"The '{label}' file is not valid CSV: {exc}"]
        ) from exc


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
    Dependency shared by /solve, /evaluate and /compare: reads the five base CSV uploads and
    returns a validated Data. Validation errors surface as 422 through app.py's handler.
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
        profs=read_uploaded_csv(profs_bytes, "professors"),
        discs=read_uploaded_csv(discs_bytes, "disciplines"),
        classes=read_uploaded_csv(classes_bytes, "classes"),
        prefs=read_uploaded_csv(prefs_bytes, "preferences"),
        eligibility=read_uploaded_csv(eligibility_bytes, "eligibility", index_col=0),
    )
    return Data(loader)
