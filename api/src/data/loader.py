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
    sections: pd.DataFrame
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
        sections: pd.DataFrame,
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
        self.sections: pd.DataFrame = sections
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
        return cls(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,

            profs=pd.read_csv(data_dir / "professors.csv"),
            discs=pd.read_csv(data_dir / "disciplines.csv"),
            sections=pd.read_csv(data_dir / "sections.csv"),
            prefs=pd.read_csv(data_dir / "preferences.csv"),
            eligibility=pd.read_csv(data_dir / "eligibility.csv", index_col=0),
            viable_solution_01=pd.read_csv(data_dir / "viable_solution_01.csv"),
        )

    def _clean_data(
        self,
        default_max_TO: float,
        default_max_DELTA: float,
        default_max_DR: int
        ) -> None:
        for attr in ["discs", "sections", "prefs"]:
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

