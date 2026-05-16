from pathlib import Path
import pandas as pd

class DataLoader:
    FILL_ZERO_TABLES = (
            "disciplines", "professors", "classes", "preferences",
            )

    def __init__(self, base_dir: Path) -> None:
        raw = base_dir / "data/raw"

        self.disciplines = pd.read_csv(raw / "disciplines.csv")
        self.professors = pd.read_csv(raw / "professors.csv")
        self.can_teach = pd.read_csv(raw / "can_teach_bin_matrix.csv", index_col=0)
        self.classes = pd.read_csv(raw / "classes.csv")
        self.preferences = pd.read_csv(raw / "preferences.csv")
        self.viable_solution_01 = pd.read_csv(raw / "viable_solution_01.csv")

        self._clean_data()

    def _clean_data(self) -> None:
        for attr in self.FILL_ZERO_TABLES:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.can_teach = self.can_teach.fillna(0).astype(int)
