"""Builders for the small in-memory instances the unit tests run on

Column names are irrelevant (DataLoader renames by position), but the count and
order must match Constants. Defaults are set so V1-V5 pass without the caller
thinking about them.
"""
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

import pandas as pd

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader

SEMESTERS: list[int] = [1, 2]


def professor(
    alias: str,
    *,
    category: str = "Q",
    active: tuple[int, int] = (1, 1),
    min_load: tuple[int, int] = (0, 0),
    max_TO: Any = 100,
    max_DELTA: Any = 8,
    max_DR: Any = 2,
) -> list[Any]:
    """One Professors row, in CSV order

    Nome, Abreviação, Categoria, Ativo <s>*, CH mínima <s>*, CH excedente,
    Desbalanceamento, Repetição
    """
    return [
        f"Professor {alias}", alias, category,
        active[0], active[1],
        min_load[0], min_load[1],
        max_TO, max_DELTA, max_DR,
    ]


def discipline(alias: str, *, hours: int = 4) -> list[Any]:
    """Nome, Abreviação, CH"""
    return [f"Discipline {alias}", alias, hours]


def klass(
    disc: str, *, semester: int = 1, number: int = 1, preassigned: str = ""
) -> list[Any]:
    """Semestre, Disciplina, Turma, Turno, Cursos, Professor pré-atribuído"""
    return [semester, disc, number, "M", "COURSE", preassigned]


def preference(
    prof: str, disc: str, *, semester: int = 1, number: int = 1, value: int = 5
) -> list[Any]:
    """Professor, Semestre, Disciplina, Turma, Preferência"""
    return [prof, semester, disc, number, value]


def make_data(
    *,
    profs: Sequence[Sequence[Any]],
    discs: Sequence[Sequence[Any]],
    classes: Sequence[Sequence[Any]],
    prefs: Iterable[Sequence[Any]] = (),
    eligibility: Mapping[str, Iterable[str]] | None = None,
    max_TO: float = 100,
    max_DELTA: float = 8,
    max_DR: int = 2,
    max_PDS: int = 2,
    excluded_categories: Iterable[str] = DEFAULTS.excluded_categories,
) -> Data:
    """Builds a Data over frames assembled in memory.

    `eligibility` maps a professor alias to the disciplines they may teach. The
    matrix is filled out for every professor and discipline, so an omitted one
    teaches nothing.
    """
    prof_aliases: list[str] = [str(row[1]) for row in profs]
    disc_aliases: list[str] = [str(row[1]) for row in discs]
    eligibility = eligibility or {}

    elig_frame: pd.DataFrame = pd.DataFrame(
        [
            [1 if disc_alias in set(eligibility.get(prof_alias, ())) else 0
             for disc_alias in disc_aliases]
            for prof_alias in prof_aliases
        ],
        index=pd.Index(prof_aliases),
        columns=pd.Index(disc_aliases),
    )

    def frame(rows: Iterable[Sequence[Any]], width: int) -> pd.DataFrame:
        # Width is explicit because validate_structure() counts columns on
        # empty sheets too.
        return pd.DataFrame(list(rows), columns=pd.Index(range(width)))

    loader = DataLoader(
        default_max_TO=max_TO,
        default_max_DELTA=max_DELTA,
        default_max_DR=max_DR,
        default_max_PDS=max_PDS,
        excluded_categories=excluded_categories,
        profs=frame(profs, 6 + 2 * len(SEMESTERS)),
        discs=frame(discs, 3),
        classes=frame(classes, 6),
        prefs=frame(prefs, 5),
        eligibility=elig_frame,
        semesters=list(SEMESTERS),
    )
    return Data(loader)
