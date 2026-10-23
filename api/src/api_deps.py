"""FastAPI dependencies that turn uploaded CSVs into a validated Data"""
import asyncio
from io import BytesIO

import pandas as pd
from fastapi import File, HTTPException, Query, UploadFile

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import SHEET_LABELS, Code, ErrorTarget, Problem, Sheet

# Per file. nginx caps the whole request at the same figure
# (client_max_body_size), so this is the bound that holds when the API is
# reached directly.
MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024


async def read_upload(upload: UploadFile, which: str) -> bytes:
    """Reads an upload into memory, refusing one above MAX_UPLOAD_BYTES first.

    Args:
        upload: The multipart file
        which: Subject of the refusal, e.g. "A planilha 'Professores'"

    Returns:
        The file's bytes

    Raises:
        HTTPException: 413, the upload is larger than MAX_UPLOAD_BYTES.
    """
    if upload.size is not None and upload.size > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=(
                f"{which} tem mais de {MAX_UPLOAD_BYTES // (1024 * 1024)} MB, o máximo "
                "que a API aceita por arquivo."
            ),
        )
    return await upload.read()


def _parse_csv(
    raw: bytes, code: Code, which: str, targets: tuple[ErrorTarget, ...], index_col: int | None
) -> pd.DataFrame:
    """Parses CSV bytes, reporting each way pandas can refuse them as a Problem.

    Args:
        raw: Bytes of the upload
        code: Rule code the problem is reported under
        which: Subject of the problem's prose, e.g. "O arquivo enviado"
        targets: Where the UI should jump, empty for a solution file
        index_col: Column to use as the frame index, or None

    Returns:
        The parsed frame

    Raises:
        DataValidationError: The upload is empty, not UTF-8, or unparseable.
    """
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
        # pandas' own text is English and names tokenizer internals, so only
        # the fact of the failure is passed on.
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} não é um CSV válido.",
            fix=(
                "Exporte-o como CSV novamente, sem células mescladas ou separadores "
                "soltos: todas as linhas devem ter o mesmo número de colunas."
            ),
            targets=targets,
        )]) from exc


def read_sheet_csv(raw: bytes, sheet: Sheet, index_col: int | None = None) -> pd.DataFrame:
    """Parses one of the five input sheets.

    Args:
        raw: Bytes of the upload
        sheet: The tab the upload came from, which becomes the error target
        index_col: Column to use as the frame index, for the eligibility
            matrix. None for the schema-driven sheets.

    Returns:
        The parsed frame

    Raises:
        DataValidationError: S8, the upload is empty, not UTF-8, or
            unparseable. Raised rather than propagated so the caller gets a
            422 pointing at the tab, not a 500.
    """
    return _parse_csv(
        raw, Code.S8, "O arquivo enviado", (ErrorTarget(sheet=sheet),), index_col
    )


def read_solution_csv(raw: bytes, filename: str) -> pd.DataFrame:
    """Parses an uploaded solution.

    A solution arrives as a file, not from a tab, so there is nowhere to send
    the user and the filename identifies it in the prose instead. The filename
    is user input and never becomes a target: a file called "professors" must
    not be mistaken for the Professors sheet.

    Args:
        raw: Bytes of the upload
        filename: The name the file was uploaded under

    Returns:
        The parsed frame

    Raises:
        DataValidationError: A1, the upload is empty, not UTF-8, or
            unparseable.
    """
    return _parse_csv(raw, Code.A1, f"'{filename}'", (), None)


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
    # Hours, like the per-professor columns: a 4.5 would be truncated to 4.
    default_max_TO: int = Query(DEFAULTS.max_TO, ge=0),
    default_max_DELTA: int = Query(DEFAULTS.max_DELTA, ge=0),
    default_max_PDS: int = Query(DEFAULTS.max_PDS, ge=0),
    default_max_DR: int = Query(DEFAULTS.max_DR, ge=0),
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
        HTTPException: 413, a sheet is larger than MAX_UPLOAD_BYTES.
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
    ) = await asyncio.gather(*(
        read_upload(upload, f"A planilha '{SHEET_LABELS[sheet]}'")
        for upload, sheet in (
            (professors, Sheet.PROFESSORS),
            (disciplines, Sheet.DISCIPLINES),
            (classes, Sheet.CLASSES),
            (preferences, Sheet.PREFERENCES),
            (eligibility, Sheet.ELIGIBILITY),
        )
    ))

    def load() -> Data:
        loader: DataLoader = DataLoader(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,
            excluded_categories=split_categories(excluded_categories),
            profs=read_sheet_csv(profs_bytes, Sheet.PROFESSORS),
            discs=read_sheet_csv(discs_bytes, Sheet.DISCIPLINES),
            classes=read_sheet_csv(classes_bytes, Sheet.CLASSES),
            prefs=read_sheet_csv(prefs_bytes, Sheet.PREFERENCES),
            eligibility=read_sheet_csv(eligibility_bytes, Sheet.ELIGIBILITY, index_col=0),
        )
        return Data(loader)

    # Parsing, S1-S7 and V1-V5 are CPU work over whole frames, so they run off
    # the event loop like the solve itself; the loop stays free to answer
    # polls meanwhile.
    return await asyncio.to_thread(load)
