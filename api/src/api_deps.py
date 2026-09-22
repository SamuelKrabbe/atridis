"""FastAPI dependencies that turn uploaded CSVs into a validated Data"""
import asyncio
from io import BytesIO

import pandas as pd
from fastapi import File, UploadFile

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


def _sheet_or_none(label: str) -> Sheet | None:
    """Returns the sheet a label names, or None when it names a file."""
    try:
        return Sheet(label)
    except ValueError:
        return None


def read_uploaded_csv(raw: bytes, label: str, index_col: int | None = None) -> pd.DataFrame:
    """Parses one uploaded CSV.

    Args:
        raw: Bytes of the upload
        label: Sheet id the upload belongs to, which becomes the error target,
            or the filename of an uploaded solution, which has no tab to jump
            to and is named in the message instead
        index_col: Column to use as the frame index, for the eligibility
            matrix. None for the schema-driven sheets.

    Returns:
        The parsed frame

    Raises:
        DataValidationError: The upload is empty, not UTF-8, or unparseable.
            Raised rather than propagated so the caller gets a 422 naming the
            file, not a 500.
    """
    sheet: Sheet | None = _sheet_or_none(label)
    if sheet is not None:
        code: Code = Code.S8
        targets: tuple[ErrorTarget, ...] = (ErrorTarget(sheet=sheet),)
        which: str = "O arquivo enviado"
    else:
        # A solution arrives as a file, not from a tab, so there is nowhere to
        # send the user and the filename has to identify it in the prose.
        code = Code.A1
        targets = ()
        which = f"'{label}'"

    if not raw.strip():
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} está vazio.",
            fix="Adicione uma linha de cabeçalho e ao menos uma linha de dados, e envie novamente.",
            targets=targets,
        )])

    try:
        return pd.read_csv(BytesIO(raw), index_col=index_col)
    except UnicodeDecodeError as exc:
        # The UI re-serializes the five sheets before sending them, so only a
        # solution reaches here as the bytes the user's spreadsheet wrote, and
        # a plain CSV export encodes accented names in the local codepage.
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} não está em texto UTF-8, portanto não pode ser lido.",
            fix="Exporte-o novamente como CSV UTF-8, e não como CSV comum.",
            targets=targets,
        )]) from exc
    except pd.errors.EmptyDataError as exc:
        # Not a header-only file, which parses into zero rows: this is content
        # pandas finds no columns in at all, a lone byte-order mark being the
        # one that reaches here in practice.
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} não tem colunas legíveis.",
            fix="Adicione uma linha de cabeçalho e ao menos uma linha de dados, e envie novamente.",
            targets=targets,
        )]) from exc
    except pd.errors.ParserError as exc:
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} não é um CSV válido: {exc}",
            fix="Exporte-o como CSV novamente, sem células mescladas ou separadores soltos.",
            targets=targets,
        )]) from exc


def split_categories(text: str) -> list[str]:
    """Splits a comma-separated category list, dropping blank entries.

    Args:
        text: The query parameter as sent, e.g. "S,V,E". An empty string names
            no category at all.

    Returns:
        The categories, trimmed but otherwise as sent
    """
    return [category.strip() for category in text.split(",") if category.strip()]


async def build_data(
    default_max_TO: float = DEFAULTS.max_TO,
    default_max_DELTA: float = DEFAULTS.max_DELTA,
    default_max_DR: int = DEFAULTS.max_DR,
    default_max_PDS: int = DEFAULTS.max_PDS,
    # Comma-separated because "exclude nothing" has to be expressible: a list
    # parameter sent with no values falls back to its default.
    excluded_categories: str = ",".join(DEFAULTS.excluded_categories),
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
) -> Data:
    """Reads the five base CSV uploads into a validated Data.

    Shared by /solve, /evaluate and /compare, so all three leave the same
    professor categories out of the objectives.

    Returns:
        The instance every endpoint works from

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
        excluded_categories=split_categories(excluded_categories),
        profs=read_uploaded_csv(profs_bytes, "professors"),
        discs=read_uploaded_csv(discs_bytes, "disciplines"),
        classes=read_uploaded_csv(classes_bytes, "classes"),
        prefs=read_uploaded_csv(prefs_bytes, "preferences"),
        eligibility=read_uploaded_csv(eligibility_bytes, "eligibility", index_col=0),
    )
    return Data(loader)
