from typing import cast
from src.utils import discipline_from_class_alias
from src.data.loader import DataLoader

class Parameters:
    SEMESTERS = {"Semestre 1": 0, "Semestre 2": 1}

    def __init__(self, loader: DataLoader) -> None:
        self._loader: DataLoader = loader
        self._build_sets()
        self._build_parameters()

    def _build_sets(self) -> None:
        loader: DataLoader = self._loader

        self.semester_to_id = self.SEMESTERS
        self.id_to_semester = {v: k for k, v in self.SEMESTERS.items()}

        self.professor_to_id: dict[str, int] = {}
        self.id_to_professor: dict[int, str] = {}
        
        for professor_id, alias, name in zip(
            loader.professors.index, 
            loader.professors["Abreviação"], 
            loader.professors["Nome"]
        ):
            prof_id = int(professor_id)
            self.professor_to_id[str(alias)] = prof_id
            self.professor_to_id[str(name)] = prof_id
            self.id_to_professor[prof_id] = str(alias)

        self.discipline_to_id: dict[str, int] = {}
        self.id_to_discipline: dict[int, str] = {}
        
        for discipline_id, alias, name in zip(
            loader.disciplines.index, 
            loader.disciplines["Abreviação"], 
            loader.disciplines["Nome"]
        ):
            disc_id = int(discipline_id)
            self.discipline_to_id[str(alias)] = disc_id
            self.discipline_to_id[str(name)] = disc_id
            self.id_to_discipline[disc_id] = str(alias)

        self.class_to_id: dict[tuple[int, int, int], int] = {
                (
                    int(class_num),
                    self.discipline_to_id[str(discipline_name)],
                    self.semester_to_id[f"Semestre {int(semester)}"]
                ): int(class_id)
                for class_id, semester, discipline_name, class_num in zip(
                    loader.classes.index,
                    loader.classes["Semestre"],
                    loader.classes["Disciplina"],
                    loader.classes["Turma"]
                    )
                }

        self.id_to_class: dict[int, tuple[int, int, int]] = {
                class_id: (
                    int(class_num),
                    self.discipline_to_id[str(discipline_name)],
                    self.semester_to_id[f"Semestre {int(semester)}"]
                )
                for class_id, semester, discipline_name, class_num in zip(
                    loader.classes.index,
                    loader.classes["Semestre"],
                    loader.classes["Disciplina"],
                    loader.classes["Turma"]
                    )
                }

    def _build_parameters(self) -> None:
        loader: DataLoader = self._loader

        # A_ps ∈ {0, 1} – 1 se o professor p está ativo no semestre s
        self.active: dict[tuple[int, int], int] = {
                (professor_id, semester_id): active
                for semester_id in self.semester_to_id.values()
                for professor_id, active in zip(
                    loader.professors.index,
                    loader.professors[f"Ativo semestre {semester_id + 1}"],
                    )
                }

        # CH^(min)_ps – carga horária mínima do professor p no semestre s
        self.min_semester_workload: dict[tuple[int, int], int] = {
                (professor_id, semester_id): min_semester_workload
                for semester_id in self.semester_to_id.values()
                for professor_id, min_semester_workload in zip(
                    loader.professors.index,
                    loader.professors[f"CH mínima semestre {semester_id + 1}"],
                    )
                }

        # CH^(min)_p – carga horária mínima anual do professor p
        self.min_annual_workload: dict[int, int] = {
                professor_id: sum(
                    min_semester_workload
                    for (prof_id, _), min_semester_workload in self.min_semester_workload.items()
                    if prof_id == professor_id
                    )
                for professor_id in loader.professors.index
                }

        # E^(max)_p – carga horária excedente máxima anual do professor p
        self.max_annual_excess_workload: dict[int, int] = {
                professor_id: max_annual_excess_workload
                for professor_id, max_annual_excess_workload in zip(
                    loader.professors.index,
                    loader.professors[f"CH excedente ano máxima"],
                    )
                }

        # U^(max)_p – desbalanceamento máximo permitido ao professor p
        self.max_imbalance: dict[int, int] = {
                professor_id: max_imbalance
                for professor_id, max_imbalance in zip(
                    loader.professors.index,
                    loader.professors[f"Desbalanceamento máximo"],
                    )
                }

        # CH_d – carga horária semanal da disciplina d
        self.discipline_workload: dict[int, int] = {
                discipline_id: discipline_workload
                for discipline_id, discipline_workload in zip(
                    loader.disciplines.index,
                    loader.disciplines[f"CH"],
                    )
                }

        # s(t) – semestre ao qual a turma t pertence
        self.classes_semesters: dict[int, int] = {
                class_id: self.semester_to_id[f"Semestre {semester}"]
                for class_id, semester in zip(loader.classes.index, loader.classes["Semestre"])
                }

        # d(t) – disciplina da turma t
        self.classes_disciplines: dict[int, int] = {
                class_id: self.discipline_to_id[discipline_from_class_alias(class_alias)]
                for class_id, class_alias in zip(loader.classes.index, loader.classes["Abreviação"])
                }

        # L_pd ∈ {0, 1} – professor p é apto a lecionar a disciplina d
        self.aptitude: dict[tuple[int, int], int] = {
                (self.professor_to_id[professor_alias], self.discipline_to_id[discipline_alias]): int(
                    loader.can_teach.loc[professor_alias, discipline_alias]
                    )
                for professor_alias in loader.can_teach.index
                for discipline_alias in loader.can_teach.columns
                }

        # W_tp ∈ {0, ..., 10} – peso da atribuição da turma t ao professor p
        self._compute_weights()

    def _compute_weights(self) -> None:
        self.weights: dict[tuple[int, int], int] = {}

        for _, row in self._loader.preferences.iterrows():
            # I gotto fool the type checker
            professor_name: str = str(cast(str, row["Professor"])).strip()
            semester: int       = int(cast(int, row["Semestre"]))
            discipline: str     = str(cast(str, row["Disciplina"])).strip()
            class_num: int      = int(cast(int, row["Turma"]))
            preference: int     = int(cast(int, row["Preferência"]))

            if professor_name not in self.professor_to_id:
                print(f"Warning: Professor {professor_name} does not exist. Skipping.")
                continue

            if f"Semestre {semester}" not in self.semester_to_id:
                print(f"Warning: Semester {semester} does not exist. Skipping.")
                continue

            if discipline not in self.discipline_to_id:
                print(f"Warning: Discipline {discipline} does not exist. Skipping.")
                continue

            professor_id: int = self.professor_to_id[professor_name]
            semester_id: int  = self.semester_to_id[f"Semestre {semester}"]
            discipline_id: int = self.discipline_to_id[discipline]

            lookup_key = (class_num, discipline_id, semester_id)

            if lookup_key not in self.class_to_id:
                print(f"Warning: Class {class_num} for {discipline} in Semester {semester} does not exist. Skipping.")
                continue

            class_id: int = self.class_to_id[lookup_key]

            if not self.active[professor_id, semester_id]:
                weight = 0
            elif preference > 0:
                weight = max(2, preference)
            else:
                weight = int(self.aptitude[professor_id, discipline_id])

            self.weights[class_id, professor_id] = weight
