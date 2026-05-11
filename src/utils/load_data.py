from pathlib import Path
import pandas as pd

from src.models.data import ProcessedData, RawData

BASE_DIR = Path(__file__).resolve().parent.parent.parent

def load_raw_data() -> RawData:
    subjects = pd.read_csv(BASE_DIR / "data/raw/subjects.csv")
    professors = pd.read_csv(BASE_DIR / "data/raw/professors.csv")
    can_teach = pd.read_csv(BASE_DIR / "data/raw/can_teach_bin_matrix.csv", index_col=0)
    classes = pd.read_csv(BASE_DIR / "data/raw/classes.csv")
    preferences = pd.read_csv(BASE_DIR / "data/raw/preferences.csv")
    viable_solution_01 = pd.read_csv(BASE_DIR / "data/raw/viable_solution_01.csv")

    return RawData(
        subjects=subjects,
        professors=professors,
        can_teach=can_teach,
        classes=classes,
        preferences=preferences,
        viable_solution_01=viable_solution_01,
        )

def load_processed_data() -> ProcessedData:
    raw = load_raw_data()
    
    return ProcessedData(
        subjects=raw.subjects.fillna(0),
        professors=raw.professors.fillna(0),
        can_teach=raw.can_teach.fillna(0).astype(int),
        classes=raw.classes.fillna(0),
        preferences=raw.preferences.fillna(0),
    )
