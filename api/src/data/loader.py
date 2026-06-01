from typing import Protocol
from pathlib import Path
import pandas as pd

from src.data.constants import Constants

class IDataLoader(Protocol):
    disciplines: pd.DataFrame
    professors: pd.DataFrame
    can_teach: pd.DataFrame
    classes: pd.DataFrame
    preferences: pd.DataFrame

class DataLoader:
    def __init__(
        self,
        disciplines: pd.DataFrame,
        professors: pd.DataFrame,
        can_teach: pd.DataFrame,
        classes: pd.DataFrame,
        preferences: pd.DataFrame,
        viable_solution_01: pd.DataFrame | None = None,
        max_excess_workload: float = Constants.DEFAULT_MAX_EXCESS_WORKLOAD,
        max_imbalance: float = Constants.DEFAULT_MAX_IMBALANCE,
    ):
        print(disciplines.head())
        print(professors.head())
        print(can_teach.head())
        print(classes.head())
        print(preferences.head())

        self.disciplines: pd.DataFrame = disciplines
        self.professors: pd.DataFrame = professors
        self.can_teach: pd.DataFrame = can_teach
        self.classes: pd.DataFrame = classes
        self.preferences: pd.DataFrame = preferences
        self.viable_solution_01: pd.DataFrame | None = viable_solution_01

        self._clean_data(max_excess_workload, max_imbalance)

    @classmethod
    def from_csvs(
        cls,
        data_dir: Path,
        max_excess_workload: float = Constants.DEFAULT_MAX_EXCESS_WORKLOAD,
        max_imbalance: float = Constants.DEFAULT_MAX_IMBALANCE,
    ):
        return cls(
            disciplines=pd.read_csv(data_dir / "disciplines.csv"),
            professors=pd.read_csv(data_dir / "professors.csv"),
            can_teach=pd.read_csv(data_dir / "can_teach_bin_matrix.csv", index_col=0),
            classes=pd.read_csv(data_dir / "classes.csv"),
            preferences=pd.read_csv(data_dir / "preferences.csv"),
            viable_solution_01=pd.read_csv(data_dir / "viable_solution_01.csv"),
            max_excess_workload=max_excess_workload,
            max_imbalance=max_imbalance,
        )

    def _clean_data(self, max_excess_workload: float, max_imbalance: float) -> None:
        for attr in Constants.FILL_ZERO_TABLES:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.professors[Constants.PROFESSOR_MAX_EXCESS_WORKLOAD] = (
                self.professors[Constants.PROFESSOR_MAX_EXCESS_WORKLOAD]
                ).fillna(max_excess_workload)

        self.professors[Constants.PROFESSOR_MAX_IMBALANCE] = (
                self.professors[Constants.PROFESSOR_MAX_IMBALANCE]
                ).fillna(max_imbalance)

        self.professors = self.professors.fillna(0)

        self.can_teach = self.can_teach.fillna(0).astype(int)

