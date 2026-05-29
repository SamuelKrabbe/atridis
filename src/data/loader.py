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
        self._verify_data()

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

    def _verify_data(self) -> None:
        # The total minimum professors' annual workload must be less than or equal to the total disciplines' workload
        total_min_annual_workload: float = 0.0

        for s in Constants.SEMESTERS.keys():
            total_min_annual_workload += self.professors[f"{Constants.PROFESSOR_MIN_WORKLOAD} {s}"].sum()

        total_discipline_num_classes: pd.Series = (self.disciplines[[
                f"{Constants.DISCIPLINE_NUMBER_OF_CLASSES} 1", f"{Constants.DISCIPLINE_NUMBER_OF_CLASSES} 2"
                ]].astype(int)).sum(1)

        total_discipline_workload: pd.Series = (
                self.disciplines[Constants.DISCIPLINE_WORKLOAD].multiply(total_discipline_num_classes)
                ).sum()

        if total_min_annual_workload > total_discipline_workload:
            print(f"ERROR: The total minimum professors' annual workload ({total_min_annual_workload}) exceeds the total disciplines' workload ({total_discipline_workload})")
            _exit(1)

        # The total disciplines' workload must be less than or equal to the total minimum professors' annual workload 
        # plus the maximum professors' annual excess workload
        total_max_annual_excess_workload: pd.Series = (
                self.professors[Constants.PROFESSOR_MAX_EXCESS_WORKLOAD].astype(int)
                ).sum()

        if total_discipline_workload > (total_min_annual_workload + total_max_annual_excess_workload):
            print(f"ERROR: The total disciplines' workload ({total_discipline_workload}) exceeds the total minimum professors' annual workload ({total_min_annual_workload}) + the total maximum professors' annual excess workload")
            _exit(1)
