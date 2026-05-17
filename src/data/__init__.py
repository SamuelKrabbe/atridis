from pathlib import Path
import pandas as pd
from src.data.loader import DataLoader
from src.data.parameters import Parameters
from src.data.printer import DataPrinter

class Data:
    def __init__(self, base_dir: Path) -> None:
        self._loader: DataLoader = DataLoader(base_dir)
        self._params: Parameters = Parameters(self._loader)
        self._printer: DataPrinter = DataPrinter(self._loader, self._params)

        # Data
        self.disciplines: pd.DataFrame = self._loader.disciplines
        self.professors: pd.DataFrame = self._loader.professors
        self.can_teach: pd.DataFrame = self._loader.can_teach
        self.classes: pd.DataFrame = self._loader.classes
        self.preferences: pd.DataFrame = self._loader.preferences
        self.viable_solution_01: pd.DataFrame = self._loader.viable_solution_01

        print(self.classes.head())

        # Indexes and Sets (they are just lookup dicts)
        self.professor_to_id: dict[str, int] = self._params.professor_to_id
        self.discipline_to_id: dict[str, int] = self._params.discipline_to_id
        self.semester_to_id: dict[str, int] = self._params.semester_to_id
        self.class_to_id: dict[tuple[int, int, int], int] = self._params.class_to_id
        self.id_to_professor: dict[int, str] = self._params.id_to_professor
        self.id_to_discipline: dict[int, str] = self._params.id_to_discipline
        self.id_to_semester: dict[int, str] = self._params.id_to_semester
        self.id_to_class: dict[int, tuple[int, int, int]] = self._params.id_to_class

        # Parameters 
        self.active: dict[tuple[int, int], int] = self._params.active
        self.min_semester_workload: dict[tuple[int, int], int] = self._params.min_semester_workload
        self.min_annual_workload: dict[int, int] = self._params.min_annual_workload
        self.max_annual_excess_workload: dict[int, int] = self._params.max_annual_excess_workload
        self.max_imbalance: dict[int, int] = self._params.max_imbalance
        self.discipline_workload: dict[int, int] = self._params.discipline_workload
        self.classes_semesters: dict[int, int] = self._params.classes_semesters
        self.classes_disciplines: dict[int, int] = self._params.classes_disciplines
        self.aptitude: dict[tuple[int, int], int] = self._params.aptitude
        self.weights: dict[tuple[int, int], int] = self._params.weights

    def print_sets(self, target: str = "all") -> None:
        self._printer.print_sets(target)

    def print_parameters(self, target: str = "all") -> None:
        self._printer.print_parameters(target)
