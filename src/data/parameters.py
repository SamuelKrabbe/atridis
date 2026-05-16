from src.utils import make_lookup, discipline_from_class_alias
from src.data.loader import DataLoader

class Parameters:
    SEMESTERS = {"Semestre 1": 0, "Semestre 2": 1}

    def __init__(self, loader: DataLoader) -> None:
        self._loader = loader
        self._build_sets()
        self._build_parameters()

    def _build_sets(self) -> None:
        loader = self._loader

        self.professor_to_id, self.id_to_professor = make_lookup(loader.professors["Abreviação"])
        self.discipline_to_id, self.id_to_discipline = make_lookup(loader.disciplines["Abreviação"])
        self.class_to_id, self.id_to_class = make_lookup(loader.classes["Abreviação"])

        self.semester_to_id = self.SEMESTERS
        self.id_to_semester = {v: k for k, v in self.SEMESTERS.items()}

    def _build_parameters(self) -> None:
        loader = self._loader

        self.p_active_in_s: dict[tuple[int, int], int] = {
                (professor_id, semester_id): active
                for semester_id in self.semester_to_id.values()
                for professor_id, active in zip(
                    loader.professors.index,
                    loader.professors[f"Ativo semestre {semester_id + 1}"],
                    )
                }

        self.classes_semesters: dict[int, int] = {
                class_id: self.semester_to_id[f"Semestre {semester}"]
                for class_id, semester in zip(loader.classes.index, loader.classes["Semestre"])
                }

        self.classes_disciplines: dict[int, int] = {
                class_id: self.discipline_to_id[discipline_from_class_alias(alias)]
                for class_id, alias in zip(loader.classes.index, loader.classes["Abreviação"])
                }

        self.p_can_teach_d: dict[tuple[int, int], int] = {
                (self.professor_to_id[professor_alias], self.discipline_to_id[discipline_alias]): int(
                    loader.can_teach.loc[professor_alias, discipline_alias]
                    )
                for professor_alias in loader.can_teach.index
                for discipline_alias in loader.can_teach.columns
                }
