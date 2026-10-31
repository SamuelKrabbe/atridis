"""Canonical column labels, weights and layouts of the input sheets"""
from collections.abc import Sequence
from typing import Any

import pandas as pd


def normalize_category(value: Any) -> str:
    """Returns a professor category as it is compared: trimmed, upper case.

    Both the sheet's cells and the run's excluded set go through it, so "s " in
    the sheet and "S" in the settings name the same category.
    """
    return str(value).strip().upper()


def is_empty_optional(value: Any) -> bool:
    """Whether an optional cell was left empty in the sheet.

    DataLoader fills blanks with 0 and pandas may read that 0 back as 0.0, so
    both count as empty alongside NaN and whitespace.
    """
    return bool(pd.isna(value)) or str(value).strip() in ("0", "0.0", "")


class Constants:
    """Canonical column labels, weights and sheet layouts

    The labels are never matched against the raw CSV header text:
    DataLoader._rename_columns_by_position() renames by position, so a typo or
    rewording in the source header cannot break parsing. Only the column count
    and order matter, and DataValidator.validate_structure() checks those
    before the rename.

    The eligibility sheet is the exception: its columns are data (discipline
    aliases, in no fixed order or count), so it stays matched by name.
    """

    DISC_NAME: str = "Nome"
    DISC_ALIAS: str = "Abreviação"
    DISC_H: str = "CH"

    PROF_NAME: str = "Nome"
    PROF_ALIAS: str = "Abreviação"
    PROF_CATEGORY: str = "Categoria"
    # pandas.read_csv's default NA spellings, upper-cased as categories are
    # compared. A code spelled like one arrives as a blank cell, or as a code
    # another pandas reader would take for one.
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

    # Output header text only (SolutionReporter). Reading an externally
    # supplied solution goes by the SOLUTION_*_IDX positions below.
    SOLUTION_SEM: str = "Semestre"
    SOLUTION_DISC: str = "Disciplina"
    SOLUTION_CLASS_NUM: str = "Turma"
    SOLUTION_PROF_ASSIGNED: str = "Professor atribuído"

    WEIGHT_MAX: int = 10
    WEIGHT_PREASSIGNED: int = 10
    WEIGHT_MIN_PREF: int = 2
    WEIGHT_ZERO: int = 0

    # Disciplines that are one course split across the two semesters: R6 caps
    # them per semester, R7 skips them, and N_p leaves them out.
    PDS_DISC_ALIASES: tuple[str, ...] = ("PDS1", "PDS2")

    # Raw input columns, in source CSV order. They drive both the rename in
    # DataLoader and the column-count message in DataValidator, so the layout
    # reported to the user cannot drift from the one assumed.

    DISC_COLUMN_LABELS: tuple[str, ...] = (DISC_NAME, DISC_ALIAS, DISC_H)

    # Unused by the solver, but they hold their slots so CLASS_PREASSIGNED
    # stays at 5.
    CLASS_DESCRIPTIVE_LABELS: tuple[str, ...] = ("Turno", "Cursos")
    CLASS_COLUMN_LABELS: tuple[str, ...] = (
        CLASS_SEM, CLASS_DISC, CLASS_NUM, *CLASS_DESCRIPTIVE_LABELS, CLASS_PREASSIGNED
    )
    CLASS_PREASSIGNED_IDX: int = len(CLASS_COLUMN_LABELS) - 1
    # DataLoader keeps the source header on the descriptive columns, so they
    # can only be read by position.
    CLASS_SHIFT_IDX: int = CLASS_COLUMN_LABELS.index(CLASS_DESCRIPTIVE_LABELS[0])

    PREF_COLUMN_LABELS: tuple[str, ...] = (
        PREF_PROF, PREF_SEM, PREF_DISC, PREF_CLASS_NUM, PREF_VALUE
    )

    # The active/min-load pair repeats per semester, so this layout is not a
    # fixed tuple.
    @staticmethod
    def prof_column_labels(semesters: Sequence[int]) -> list[str]:
        """Expected Professors layout, in CSV order, for the given semesters"""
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

    # An uploaded solution is read by position (parse_solution_row), never by
    # header.
    SOLUTION_SEM_IDX: int = 0
    SOLUTION_DISC_IDX: int = 1
    SOLUTION_CLASS_NUM_IDX: int = 2
    SOLUTION_PROF_ASSIGNED_IDX: int = 3
