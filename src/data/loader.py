import pandas as pd
from pathlib import Path

class DataLoader:
    FILL_ZERO_TABLES = (
            "disciplines", "professors", "classes", "preferences",
            )

    def __init__(self, data_dir: Path) -> None:
        self.disciplines: pd.DataFrame = pd.read_csv(data_dir / "disciplines.csv")
        self.professors: pd.DataFrame = pd.read_csv(data_dir / "professors.csv")
        self.can_teach: pd.DataFrame = pd.read_csv(data_dir / "can_teach_bin_matrix.csv", index_col=0)
        self.classes: pd.DataFrame = pd.read_csv(data_dir / "classes.csv")
        self.preferences: pd.DataFrame = pd.read_csv(data_dir / "preferences.csv")
        self.viable_solution_01: pd.DataFrame = pd.read_csv(data_dir / "viable_solution_01.csv")

        self._clean_data()

    def _clean_data(self) -> None:
        for attr in self.FILL_ZERO_TABLES:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.can_teach = self.can_teach.fillna(0).astype(int)
