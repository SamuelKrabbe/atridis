"""Nomes de coluna, pesos e layouts das planilhas de entrada."""
from collections.abc import Sequence
from typing import Any

import pandas as pd


def normalize_category(value: Any) -> str:
    """Forma comparável da categoria: sem espaços nas pontas, em maiúsculas.

    Planilha e categorias excluídas passam por aqui, então "s " e "S" batem.
    """
    return str(value).strip().upper()


def is_empty_optional(value: Any) -> bool:
    """True se a célula opcional está vazia.

    DataLoader preenche vazios com 0, que o pandas pode reler como 0.0;
    os dois contam como vazio, assim como NaN e espaços.
    """
    return bool(pd.isna(value)) or str(value).strip() in ("0", "0.0", "")


class Constants:
    """Nomes de coluna, pesos e layouts das planilhas.

    O cabeçalho do CSV nunca é comparado com estes nomes: DataLoader renomeia
    as colunas por posição, então só contam número e ordem. A exceção é
    Elegibilidade, cujas colunas são aliases de disciplina e casam por nome.
    """

    DISC_NAME: str = "Nome"
    DISC_ALIAS: str = "Abreviação"
    DISC_H: str = "CH"

    PROF_NAME: str = "Nome"
    PROF_ALIAS: str = "Abreviação"
    PROF_CATEGORY: str = "Categoria"
    # Valores que o pandas.read_csv lê como NA (em maiúsculas, como as
    # categorias são comparadas): uma categoria assim chega em branco.
    RESERVED_CATEGORY_CODES: frozenset[str] = frozenset({
        "#N/A", "#N/A N/A", "#NA", "-1.#IND", "-1.#QNAN", "-NAN", "1.#IND",
        "1.#QNAN", "<NA>", "N/A", "NA", "NAN", "NONE", "NULL",
    })
    PROF_ACTIVE: str = "Ativo semestre"
    PROF_MIN_TL: str = "CH mínima semestre"
    PROF_MAX_TO: str = "CH excedente ano máxima"
    PROF_MAX_DELTA: str = "Desbalanceamento máximo"
    PROF_MAX_DR: str = "Repetição ano máxima"

    CLASS_SEM: str = "Semestre"
    CLASS_DISC: str = "Disciplina"
    CLASS_NUM: str = "Turma"
    CLASS_PREASSIGNED: str = "Professor pré-atribuído"

    PREF_PROF: str = "Professor"
    PREF_SEM: str = "Semestre"
    PREF_DISC: str = "Disciplina"
    PREF_CLASS_NUM: str = "Turma"
    PREF_VALUE: str = "Preferência"

    # Só cabeçalho de saída; uma solução enviada é lida por SOLUTION_*_IDX.
    SOLUTION_SEM: str = "Semestre"
    SOLUTION_DISC: str = "Disciplina"
    SOLUTION_CLASS_NUM: str = "Turma"
    SOLUTION_PROF_ASSIGNED: str = "Professor atribuído"

    WEIGHT_MAX: int = 10
    WEIGHT_PREASSIGNED: int = 10
    WEIGHT_MIN_PREF: int = 2
    WEIGHT_ZERO: int = 0

    # Uma disciplina dividida em dois semestres: R6 limita por semestre, R7
    # ignora e N_p não conta.
    PDS_DISC_ALIASES: tuple[str, ...] = ("PDS1", "PDS2")

    # Ordem do CSV. Servem ao rename do DataLoader e à mensagem de contagem
    # de colunas do DataValidator: o layout mostrado é o mesmo que se lê.
    DISC_COLUMN_LABELS: tuple[str, ...] = (DISC_NAME, DISC_ALIAS, DISC_H)

    # Não usadas pelo otimizador, mas põem CLASS_PREASSIGNED na posição 5.
    CLASS_DESCRIPTIVE_LABELS: tuple[str, ...] = ("Turno", "Cursos")
    CLASS_COLUMN_LABELS: tuple[str, ...] = (
        CLASS_SEM, CLASS_DISC, CLASS_NUM, *CLASS_DESCRIPTIVE_LABELS, CLASS_PREASSIGNED
    )
    CLASS_PREASSIGNED_IDX: int = len(CLASS_COLUMN_LABELS) - 1
    # Colunas descritivas mantêm o cabeçalho original: leia por posição.
    CLASS_SHIFT_IDX: int = CLASS_COLUMN_LABELS.index(CLASS_DESCRIPTIVE_LABELS[0])

    PREF_COLUMN_LABELS: tuple[str, ...] = (
        PREF_PROF, PREF_SEM, PREF_DISC, PREF_CLASS_NUM, PREF_VALUE
    )

    @staticmethod
    def prof_column_labels(semesters: Sequence[int]) -> list[str]:
        """Professores: o par ativo/CH mínima se repete por semestre."""
        return [
            Constants.PROF_NAME,
            Constants.PROF_ALIAS,
            Constants.PROF_CATEGORY,
            *(f"{Constants.PROF_ACTIVE} {sem}" for sem in semesters),
            *(f"{Constants.PROF_MIN_TL} {sem}" for sem in semesters),
            Constants.PROF_MAX_TO,
            Constants.PROF_MAX_DELTA,
            Constants.PROF_MAX_DR,
        ]

    # Solução enviada: lida por posição (parse_solution_row), nunca pelo
    # cabeçalho.
    SOLUTION_SEM_IDX: int = 0
    SOLUTION_DISC_IDX: int = 1
    SOLUTION_CLASS_NUM_IDX: int = 2
    SOLUTION_PROF_ASSIGNED_IDX: int = 3
