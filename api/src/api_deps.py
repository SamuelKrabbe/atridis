"""FastAPI dependencies that turn uploaded CSVs into a validated Data."""
import asyncio
from io import BytesIO

import pandas as pd
from fastapi import File, UploadFile

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


def read_uploaded_csv(raw: bytes, label: str, index_col: int | None = None) -> pd.DataFrame:
    """Parses one uploaded CSV.

    Args:
        raw: Bytes of the upload.
        label: Sheet id the upload belongs to, used as the error target.
        index_col: Column to use as the frame index, for the eligibility
            matrix. None for the schema-driven sheets.

    Returns:
        The parsed frame.

    Raises:
        DataValidationError: The upload is empty or unparseable. Raised rather
            than propagated so the caller gets a 422 naming the sheet, not a
            500.
    """
    # The upload is named after its tab, so the label doubles as the jump target
    target: ErrorTarget = ErrorTarget(sheet=Sheet(label))

    if not raw.strip():
        raise DataValidationError([Problem(
            code=Code.S8,
            problem="The uploaded file is empty.",
            fix="Add at least one row to the sheet and run again.",
            targets=(target,),
        )])

    try:
        return pd.read_csv(BytesIO(raw), index_col=index_col)
    except pd.errors.EmptyDataError as exc:
        raise DataValidationError([Problem(
            code=Code.S8,
            problem="The uploaded file has a header but no rows.",
            fix="Add at least one row to the sheet and run again.",
            targets=(target,),
        )]) from exc
    except pd.errors.ParserError as exc:
        raise DataValidationError([Problem(
            code=Code.S8,
            problem=f"The uploaded file is not valid CSV: {exc}",
            fix="Export the sheet as CSV again, without merged cells or stray separators.",
            targets=(target,),
        )]) from exc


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
    """Reads the five base CSV uploads into a validated Data.

    Shared by /solve, /evaluate and /compare.

    Returns:
        The instance every endpoint works from.

    Raises:
        DataValidationError: Any sheet failed structural, referential or
            logical validation. Surfaces as a 422 through app.py's handler.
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
