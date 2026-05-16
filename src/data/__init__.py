from pathlib import Path
from src.data.loader import DataLoader
from src.data.parameters import Parameters
from src.data.printer import DataPrinter

class Data:
    def __init__(self, base_dir: Path) -> None:
        self._loader = DataLoader(base_dir)
        self._params = Parameters(self._loader)
        self._printer = DataPrinter(self._loader, self._params)

        # Data
        self.disciplines = self._loader.disciplines
        self.professors = self._loader.professors
        self.can_teach = self._loader.can_teach
        self.classes = self._loader.classes
        self.preferences = self._loader.preferences
        self.viable_solution_01 = self._loader.viable_solution_01

        # Indexes and Sets (they are just lookup dicts)
        self.professor_to_id = self._params.professor_to_id
        self.discipline_to_id = self._params.discipline_to_id
        self.semester_to_id = self._params.semester_to_id
        self.class_to_id = self._params.class_to_id
        self.id_to_professor = self._params.id_to_professor
        self.id_to_discipline = self._params.id_to_discipline
        self.id_to_semester = self._params.id_to_semester
        self.id_to_class = self._params.id_to_class

        # Parameters 
        self.p_active_in_s = self._params.p_active_in_s
        self.classes_semesters = self._params.classes_semesters
        self.classes_disciplines = self._params.classes_disciplines
        self.p_can_teach_d = self._params.p_can_teach_d

    def print_sets(self, target: str = "all") -> None:
        self._printer.print_sets(target)

    def print_parameters(self, target: str = "all") -> None:
        self._printer.print_parameters(target)
