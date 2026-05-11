from dataclasses import dataclass
import pandas as pd

@dataclass
class RawData:
    subjects: pd.DataFrame
    professors: pd.DataFrame
    can_teach: pd.DataFrame
    classes: pd.DataFrame
    preferences: pd.DataFrame
    viable_solution_01: pd.DataFrame

@dataclass  
class ProcessedData:
    subjects: pd.DataFrame
    professors: pd.DataFrame
    can_teach: pd.DataFrame
    classes: pd.DataFrame
    preferences: pd.DataFrame
