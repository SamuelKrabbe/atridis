from typing import Protocol
from pathlib import Path
import pandas as pd

from src.data.constants import Constants

class IDataLoader(Protocol):
    default_max_TO: float
    default_max_DELTA: float
    default_max_DR: int
    default_max_PDS: int

    profs: pd.DataFrame
    discs: pd.DataFrame
    classes: pd.DataFrame
    prefs: pd.DataFrame

    # Binary Matrix of who is eligible to teach what
    eligibility: pd.DataFrame

class DataLoader:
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
        viable_solution_01: pd.DataFrame | None = None
    ):
        self.default_max_TO: float = default_max_TO
        self.default_max_DELTA: float = default_max_DELTA
        self.default_max_DR: int = default_max_DR
        self.default_max_PDS: int = default_max_PDS

        self.profs: pd.DataFrame = profs
        self.discs: pd.DataFrame = discs
        self.classes: pd.DataFrame = classes
        self.prefs: pd.DataFrame = prefs
        self.eligibility: pd.DataFrame = eligibility
        self.viable_solution_01: pd.DataFrame | None = viable_solution_01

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
    ):
        csv_files = list(data_dir.glob("*.csv"))

        # Helper function to find a file containing the keyword (case-insensitive)
        def find_file_by_keyword(keyword: str, required: bool = True) -> Path | None:
            for path in csv_files:
                if keyword.lower() in path.name.lower():
                    return path
            if required:
                raise FileNotFoundError(
                        f"Could not find a CSV file" 
                        f"containing '{keyword}' in {data_dir}"
                        )
            return None

        prof_path = find_file_by_keyword("professor")
        disc_path = find_file_by_keyword("discipline")
        class_path = find_file_by_keyword("class")
        pref_path = find_file_by_keyword("preference")
        elig_path = find_file_by_keyword("eligibility")
        
        solution_path = find_file_by_keyword("viable_solution", required=False)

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
            viable_solution_01=pd.read_csv(solution_path) if solution_path else None,
        )

    def _clean_data(
        self,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int
    ) -> None:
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
