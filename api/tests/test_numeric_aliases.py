"""Aliases de professor numéricos lidos de CSV.

Uma coluna de aliases numéricos com uma célula vazia vira float no pandas: o
alias 123 chega como 123.0 e não pode virar um S6.
"""
from pathlib import Path

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader

CSVS: dict[str, str] = {
    "professors.csv": (
        "Nome,Abreviação,Categoria,Ativo 1,Ativo 2,CH 1,CH 2,TO,Delta,DR\n"
        "Prof 123,123,Q,1,1,4,0,,,\n"
        "Prof 456,456,Q,1,1,0,0,,,\n"
    ),
    "disciplines.csv": "Nome,Abreviação,CH\nDisciplina A,DA,4\n",
    "classes.csv": (
        "Semestre,Disciplina,Turma,Turno,Cursos,Professor pré-atribuído\n"
        "1,DA,1,M,C,123\n"
        "1,DA,2,M,C,\n"
    ),
    "preferences.csv": "Professor,Semestre,Disciplina,Turma,Preferência\n",
    "eligibility.csv": ",DA\n123,1\n456,1\n",
}


def test_a_numeric_preassigned_alias_beside_a_blank_matches_its_professor(
    tmp_path: Path,
) -> None:
    for name, content in CSVS.items():
        (tmp_path / name).write_text(content, encoding="utf-8")

    data = Data(DataLoader.from_csvs(
        tmp_path,
        default_max_TO=DEFAULTS.max_TO,
        default_max_DELTA=DEFAULTS.max_DELTA,
        default_max_DR=DEFAULTS.max_DR,
        default_max_PDS=DEFAULTS.max_PDS,
        excluded_categories=DEFAULTS.excluded_categories,
    ))

    first_class: int = data.class_to_id[(1, data.disc_to_id["DA"], 1)]
    assert data.preassigned == {first_class: data.prof_to_id["123"]}
