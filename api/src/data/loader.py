"""Reading of the five input sheets, and the entry point to validation"""
from collections.abc import Iterable
from pathlib import Path
from typing import Any, Protocol

import pandas as pd

from src.data.constants import Constants
from src.data.validator import DataValidator


def normalize_category(value: Any) -> str:
    """Returns a professor category as it is compared: trimmed, upper case.

    Both the sheet's cells and the run's excluded set go through it, so "s " in
    the sheet and "S" in the settings name the same category.
    """
    return str(value).strip().upper()


class IDataLoader(Protocol):
    """The attributes Data reads off a loader"""
    default_max_TO: float
    default_max_DELTA: float
    default_max_DR: int
    default_max_PDS: int
    excluded_categories: frozenset[str]

    profs: pd.DataFrame
    discs: pd.DataFrame
    classes: pd.DataFrame
    prefs: pd.DataFrame
    eligibility: pd.DataFrame
    semesters: list[int]

class DataLoader:
    """Holds the five input sheets as DataFrames and validates them.

    Callers either build it from DataFrames (the API path, which reads uploads)
    or from a directory of CSVs (from_csvs, the CLI path).

    Attributes:
        discs, profs, classes, prefs, eligibility: The input frames, renamed to
            the canonical labels and with blanks filled
        semesters: Semester numbers the instance covers
        excluded_categories: Professor categories the objectives leave out,
            normalized like the sheet's own category cells
    """

    def __init__(
        self,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int,
        default_max_PDS: int,
        excluded_categories: Iterable[str],
        profs: pd.DataFrame,
        discs: pd.DataFrame,
        classes: pd.DataFrame,
        prefs: pd.DataFrame,
        eligibility: pd.DataFrame,
        semesters: list[int] | None = None,
        viable_solution: pd.DataFrame | None = None,
    ) -> None:
        self.default_max_TO: float = default_max_TO
        self.default_max_DELTA: float = default_max_DELTA
        self.default_max_DR: int = default_max_DR
        self.default_max_PDS: int = default_max_PDS
        self.excluded_categories: frozenset[str] = frozenset(
            normalize_category(category) for category in excluded_categories
        )

        self.profs: pd.DataFrame = profs
        self.discs: pd.DataFrame = discs
        self.classes: pd.DataFrame = classes
        self.prefs: pd.DataFrame = prefs
        self.eligibility: pd.DataFrame = eligibility
        self.semesters: list[int] = semesters if semesters is not None else [1, 2]

        self.viable_solution: pd.DataFrame | None = viable_solution

        validator = DataValidator(self)
        validator.validate_structure()
        self._rename_columns_by_position()
        validator.validate()

        self._clean_data(
            default_max_TO,
            default_max_DELTA,
            default_max_DR
        )

    @classmethod
    def from_csvs(
        cls,
        data_dir: Path,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int,
        default_max_PDS: int,
        excluded_categories: Iterable[str],
    ) -> "DataLoader":
        """Builds a loader from a directory of CSVs, matched by filename.

        A sheet is recognised by a keyword anywhere in its filename:
        "professor", "discipline", "class", "preference", "eligibility" and,
        optionally, "viable_solution".

        Args:
            data_dir: Directory holding the sheets
            default_max_TO: Annual overload cap for a professor whose own cell
                is blank
            default_max_DELTA: Semester imbalance cap, on the same terms
            default_max_DR: Repetitions of one discipline per year, likewise
            default_max_PDS: PDS classes allowed per professor per semester
            excluded_categories: Professor categories the objectives leave
                out

        Returns:
            A loader over the parsed frames, already validated

        Raises:
            FileNotFoundError: One of the five required sheets is missing.
            DataValidationError: The sheets failed S1-S7.
        """
        csv_files: list[Path] = list(data_dir.glob("*.csv"))

        def find_file_by_keyword(keyword: str, required: bool = True) -> Path | str:
            for path in csv_files:
                if keyword.lower() in path.name.lower():
                    return path
            if required:
                raise FileNotFoundError(
                    f"Could not find a CSV file "
                    f"containing '{keyword}' in {data_dir}"
                )
            return ""

        prof_path: Path | str = find_file_by_keyword("professor")
        disc_path: Path | str = find_file_by_keyword("discipline")
        class_path: Path | str = find_file_by_keyword("class")
        pref_path: Path | str = find_file_by_keyword("preference")
        elig_path: Path | str = find_file_by_keyword("eligibility")

        solution_path: Path | str = find_file_by_keyword("viable_solution", required=False)

        return cls(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,
            excluded_categories=excluded_categories,
            profs=pd.read_csv(prof_path),
            discs=pd.read_csv(disc_path),
            classes=pd.read_csv(class_path),
            prefs=pd.read_csv(pref_path),
            eligibility=pd.read_csv(elig_path, index_col=0),
            viable_solution=pd.read_csv(solution_path) if solution_path != "" else None,
        )

    def _rename_columns_by_position(self) -> None:
        """Renames columns to the canonical labels by position, never by header.

        A typo or a reworded header in the source spreadsheet is therefore
        harmless. Safe to index blindly: validate_structure() has already
        checked the column counts. Eligibility is skipped because its columns
        are discipline aliases, that is, data.
        """
        self.discs.columns = list(Constants.DISC_COLUMN_LABELS)
        self.profs.columns = Constants.prof_column_labels(self.semesters)

        # The descriptive columns keep the source header: nothing reads them,
        # and it is the only trace of the original spreadsheet left.
        class_columns: list[str] = list(self.classes.columns)
        class_columns[0] = Constants.CLASS_SEM
        class_columns[1] = Constants.CLASS_DISC
        class_columns[2] = Constants.CLASS_NUM
        class_columns[Constants.CLASS_PREASSIGNED_IDX] = Constants.CLASS_PREASSIGNED
        self.classes.columns = class_columns

        self.prefs.columns = list(Constants.PREF_COLUMN_LABELS)

    def _clean_data(
        self,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int
    ) -> None:
        """Fills blank cells and normalizes the professor categories.

        The per-professor caps fall back to the run-wide defaults, so an empty
        cell there means "use the default", not zero. Everywhere else a blank
        becomes zero. A category is never blank here: validate() requires it.
        """
        for attr in ["discs", "classes", "prefs"]:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.profs[Constants.PROF_CATEGORY] = (
            self.profs[Constants.PROF_CATEGORY].map(normalize_category)
        )

        self.profs[Constants.PROF_MAX_TO] = (
            self.profs[Constants.PROF_MAX_TO]
        ).fillna(default_max_TO)

        self.profs[Constants.PROF_MAX_DELTA] = (
            self.profs[Constants.PROF_MAX_DELTA]
        ).fillna(default_max_DELTA)

        self.profs[Constants.PROF_MAX_DR] = (
            self.profs[Constants.PROF_MAX_DR]
        ).fillna(default_max_DR)

        self.profs = self.profs.fillna(0)
        self.eligibility = self.eligibility.fillna(0).astype(int)
