from os import _exit
import pandas as pd
from pathlib import Path

from src.data.constants import Constants

class DataLoader:
    FILL_ZERO_TABLES = (
            "disciplines", "classes", "preferences",
            )

    def __init__(
            self, 
            data_dir: Path, 
            max_excess_workload: float,
            max_imbalance: float,
            ) -> None:
        self.disciplines: pd.DataFrame = pd.read_csv(data_dir / "disciplines.csv")
        self.professors: pd.DataFrame = pd.read_csv(data_dir / "professors.csv")
        self.can_teach: pd.DataFrame = pd.read_csv(data_dir / "can_teach_bin_matrix.csv", index_col=0)
        self.classes: pd.DataFrame = pd.read_csv(data_dir / "classes.csv")
        self.preferences: pd.DataFrame = pd.read_csv(data_dir / "preferences.csv")
        self.viable_solution_01: pd.DataFrame = pd.read_csv(data_dir / "viable_solution_01.csv")

        self._clean_data(max_excess_workload, max_imbalance)

    def _clean_data(self, max_excess_workload: float, max_imbalance: float) -> None:
        for attr in self.FILL_ZERO_TABLES:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.professors[Constants.PROFESSOR_MAX_EXCESS_WORKLOAD] = (
                self.professors[Constants.PROFESSOR_MAX_EXCESS_WORKLOAD]
                ).fillna(max_excess_workload)

        self.professors[Constants.PROFESSOR_MAX_IMBALANCE] = (
                self.professors[Constants.PROFESSOR_MAX_IMBALANCE]
                ).fillna(max_imbalance)

        self.professors = self.professors.fillna(0)

        self.can_teach = self.can_teach.fillna(0).astype(int)

