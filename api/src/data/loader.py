from pathlib import Path
from typing import Protocol

import pandas as pd

from src.data.constants import Constants
from src.data.validator import DataValidator


class IDataLoader(Protocol):
    default_max_TO: float
    default_max_DELTA: float
    default_max_DR: int
    default_max_PDS: int

    profs: pd.DataFrame
    discs: pd.DataFrame
    classes: pd.DataFrame
    prefs: pd.DataFrame
    eligibility: pd.DataFrame
    semesters: list[int]

class DataLoader:
    """
    Holds the five input sheets as DataFrames and runs DataValidator over them.

    Callers either build it from DataFrames (the API path, which reads uploads) or from a
    directory of CSVs (from_csvs, the CLI path).
    """

    def __init__(
        self,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int,
        default_max_PDS: int,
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
    ) -> "DataLoader":
        csv_files: list[Path] = list(data_dir.glob("*.csv"))

        def find_file_by_keyword(keyword: str, required: bool = True) -> Path | str:
            for path in csv_files:
                if keyword.lower() in path.name.lower():
                    return path
            if required:
                raise FileNotFoundError(
                    f"Could not find a CSV file"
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
            profs=pd.read_csv(prof_path),
            discs=pd.read_csv(disc_path),
            classes=pd.read_csv(class_path),
            prefs=pd.read_csv(pref_path),
            eligibility=pd.read_csv(elig_path, index_col=0),
            viable_solution=pd.read_csv(solution_path) if solution_path != "" else None,
        )

    def _rename_columns_by_position(self) -> None:
        """
        Renames columns to the canonical Constants labels by position, never by header text,
        so a typo or a reworded header in the source spreadsheet is harmless.

        Safe to index blindly: validate_structure() has already checked the column counts.
        Eligibility is skipped because its columns are discipline aliases, that is data.
        """
        self.discs.columns = [Constants.DISC_NAME, Constants.DISC_ALIAS, Constants.DISC_H]

        prof_columns: list[str] = [Constants.PROF_NAME, Constants.PROF_ALIAS]
        prof_columns += [f"{Constants.PROF_ACTIVE} {sem}" for sem in self.semesters]
        prof_columns += [f"{Constants.PROF_MIN_TL} {sem}" for sem in self.semesters]
        prof_columns += [Constants.PROF_MAX_TO, Constants.PROF_MAX_DELTA, Constants.PROF_MAX_DR]
        self.profs.columns = prof_columns

        class_columns: list[str] = list(self.classes.columns)
        class_columns[0] = Constants.CLASS_SEM
        class_columns[1] = Constants.CLASS_DISC
        class_columns[2] = Constants.CLASS_NUM
        class_columns[Constants.CLASS_PREASSIGNED_IDX] = Constants.CLASS_PREASSIGNED
        self.classes.columns = class_columns

        self.prefs.columns = [
            Constants.PREF_PROF, Constants.PREF_SEM, Constants.PREF_DISC,
            Constants.PREF_CLASS_NUM, Constants.PREF_VALUE
        ]

    def _clean_data(
        self,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int
    ) -> None:
        """
        Fills blanks. The three per-professor caps fall back to the run-wide defaults, so an
        empty cell means "use the default", not zero. Everywhere else blank means zero.
        """
        for attr in ["discs", "classes", "prefs"]:
            setattr(self, attr, getattr(self, attr).fillna(0))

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
