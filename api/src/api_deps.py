"""Dependências do FastAPI que leem os CSVs enviados."""
import asyncio
from io import BytesIO

import pandas as pd
from fastapi import File, HTTPException, Query, UploadFile

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import SHEET_LABELS, Code, ErrorTarget, Problem, Sheet

# Por arquivo. O nginx limita a requisição inteira ao mesmo valor; este vale
# quando a API é acessada sem ele.
MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024

# Teto dos parâmetros inteiros de query, para que um valor enorme dê o 422 e
# não estoure dentro do modelo.
MAX_SETTING_INT: int = 10_000


async def read_upload(upload: UploadFile, which: str) -> bytes:
    """Lê um upload, recusando com 413 o que passa do limite.

    O Starlette já gravou a parte inteira num arquivo temporário quando isto
    roda; a recusa só evita carregá-la na memória e processá-la.

    Args:
        which: Sujeito da mensagem, ex.: "A planilha 'Professores'".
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
    """Lê um CSV, convertendo cada falha do pandas em um Problem."""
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
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} não está em texto UTF-8, portanto não pode ser lido.",
            fix="Exporte-o novamente como CSV UTF-8, e não como CSV comum.",
            targets=targets,
        )]) from exc
    except pd.errors.EmptyDataError as exc:
        # Só cabeçalho dá zero linhas, não este erro; aqui não há nem colunas,
        # na prática um BOM isolado.
        raise DataValidationError([Problem(
            code=code,
            problem=f"{which} não tem colunas legíveis.",
            fix="Adicione uma linha de cabeçalho e ao menos uma linha de dados, e envie novamente.",
            targets=targets,
        )]) from exc
    except pd.errors.ParserError as exc:
        # A mensagem do pandas é em inglês e cheia de detalhes internos.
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
    """Lê uma planilha de entrada.

    Args:
        index_col: 0 para a matriz de elegibilidade; None nas demais.

    Raises:
        DataValidationError: S8, apontando para a aba `sheet`.
    """
    return _parse_csv(
        raw, Code.S8, "O arquivo enviado", (ErrorTarget(sheet=sheet),), index_col
    )


def read_solution_csv(raw: bytes, filename: str) -> pd.DataFrame:
    """Lê uma solução enviada.

    O nome do arquivo aparece no texto, mas nunca vira alvo: é entrada do
    usuário e `Sheet(filename)` levantaria.

    Raises:
        DataValidationError: A1, sem alvo.
    """
    return _parse_csv(raw, Code.A1, f"'{filename}'", (), None)


# “Eu sou o Bom-Pastor. O bom-pastor expõe a sua vida pelas ovelhas. [...] Eu
# sou o Bom-Pastor. Conheço as minhas ovelhas e as minhas ovelhas conhecem a
# mim, como meu Pai me conhece e eu conheço o Pai. Dou a minha vida pelas minhas
# ovelhas.”
# Jo 10,11.14-15

def split_categories(text: str) -> list[str]:
    """Divide "S,V,E" em categorias, descartando as vazias."""
    return [category.strip() for category in text.split(",") if category.strip()]


async def build_data(
    # int, como as colunas por professor: 4.5 seria truncado para 4.
    default_max_TO: int = Query(DEFAULTS.max_TO, ge=0, le=MAX_SETTING_INT),
    default_max_DELTA: int = Query(DEFAULTS.max_DELTA, ge=0, le=MAX_SETTING_INT),
    default_max_PDS: int = Query(DEFAULTS.max_PDS, ge=0, le=MAX_SETTING_INT),
    default_max_DR: int = Query(DEFAULTS.max_DR, ge=0, le=MAX_SETTING_INT),
    # Texto separado por vírgula, não lista: uma lista enviada vazia cairia no
    # padrão, e "não excluir nada" precisa ser possível.
    excluded_categories: str = ",".join(DEFAULTS.excluded_categories),
    professors: UploadFile = File(...),
    disciplines: UploadFile = File(...),
    classes: UploadFile = File(...),
    preferences: UploadFile = File(...),
    eligibility: UploadFile = File(...),
) -> Data:
    """Lê e valida as cinco planilhas enviadas.

    Raises:
        HTTPException: 413, uma planilha excede MAX_UPLOAD_BYTES.
        DataValidationError: Alguma planilha falhou na validação (422).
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

    # Leitura e validação são pesadas: fora do laço de eventos, as consultas de
    # status continuam respondendo.
    return await asyncio.to_thread(load)
