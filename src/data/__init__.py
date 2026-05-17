import pandas as pd
from pathlib import Path
from collections import defaultdict

from src.data.loader import DataLoader
from src.data.printer import DataPrinter
from src.utils import discipline_from_class_alias

class Data:
    # semester: id
    SEMESTERS: dict[int, int] = {1: 0, 2: 1}
    
    # Column names
    DISCIPLINE_NAME: str = "Nome"
    DISCIPLINE_ALIAS: str = "Abreviação"
    DISCIPLINE_WORKLOAD: str = "CH"
    
    PROFESSOR_NAME: str = "Nome"
    PROFESSOR_ALIAS: str = "Abreviação"
    PROFESSOR_ACTIVE: str = "Ativo semestre"
    PROFESSOR_MIN_WORKLOAD: str = "CH mínima semestre"
    PROFESSOR_MAX_EXCESS_WORKLOAD: str = "CH excedente ano máxima"
    PROFESSOR_MAX_IMBALANCE: str = "Desbalanceamento máximo"
    
    CLASS_SEMESTER: str = "Semestre"
    CLASS_DISCIPLINE: str = "Disciplina"
    CLASS_NUMBER: str = "Turma"
    CLASS_ALIAS: str = "Abreviação"
    CLASS_PRE_ASSIGNED: str = "Professor pré-atribuído"
    
    PREFERENCE_PROFESSOR: str = "Professor"
    PREFERENCE_SEMESTER: str = "Semestre"
    PREFERENCE_DISCIPLINE: str = "Disciplina"
    PREFERENCE_CLASS_NUMBER: str = "Turma"
    PREFERENCE_VALUE: str = "Preferência"
    
    WEIGHT_PRE_ASSIGNED: int = 10
    WEIGHT_MIN_PREFERENCE: int = 2
    WEIGHT_ZERO: int = 0

    def __init__(self, data_dir: Path) -> None:
        self._loader: DataLoader = DataLoader(data_dir)
        self._build_sets()
        self._build_parameters()
        self._printer: DataPrinter = DataPrinter(self._loader, self)

        # Raw Data
        self.disciplines: pd.DataFrame = self._loader.disciplines
        self.professors: pd.DataFrame = self._loader.professors
        self.can_teach: pd.DataFrame = self._loader.can_teach
        self.classes: pd.DataFrame = self._loader.classes
        self.preferences: pd.DataFrame = self._loader.preferences
        self.viable_solution_01: pd.DataFrame = self._loader.viable_solution_01

    def _build_sets(self) -> None:
        loader: DataLoader = self._loader

        self.semester_to_id: dict[int, int] = self.SEMESTERS
        self.id_to_semester: dict[int, int] = {v: k for k, v in self.SEMESTERS.items()}

        self.professor_to_id: dict[str, int] = {}
        self.id_to_professor: dict[int, str] = {}
        
        for professor_id, alias, name in zip(
            loader.professors.index, 
            loader.professors[self.PROFESSOR_ALIAS], 
            loader.professors[self.PROFESSOR_NAME]
        ):
            prof_id: int = int(professor_id)
            self.professor_to_id[str(alias)] = prof_id
            self.professor_to_id[str(name)] = prof_id
            self.id_to_professor[prof_id] = str(alias)

        self.discipline_to_id: dict[str, int] = {}
        self.id_to_discipline: dict[int, str] = {}
        
        for discipline_id, alias, name in zip(
            loader.disciplines.index, 
            loader.disciplines[self.DISCIPLINE_ALIAS], 
            loader.disciplines[self.DISCIPLINE_NAME]
        ):
            disc_id: int = int(discipline_id)
            self.discipline_to_id[str(alias)] = disc_id
            self.discipline_to_id[str(name)] = disc_id
            self.id_to_discipline[disc_id] = str(alias)

        self.class_to_id: dict[tuple[int, int, int], int] = {
                (
                    int(class_num),
                    self.discipline_to_id[str(discipline_name)],
                    self.semester_to_id[int(semester)]
                ): int(class_id)
                for class_id, semester, discipline_name, class_num in zip(
                    loader.classes.index,
                    loader.classes[self.CLASS_SEMESTER],
                    loader.classes[self.CLASS_DISCIPLINE],
                    loader.classes[self.CLASS_NUMBER]
                    )
                }

        self.id_to_class: dict[int, tuple[int, int, int]] = {
                class_id: (
                    int(class_num),
                    self.discipline_to_id[str(discipline_name)],
                    self.semester_to_id[int(semester)]
                )
                for class_id, semester, discipline_name, class_num in zip(
                    loader.classes.index,
                    loader.classes[self.CLASS_SEMESTER],
                    loader.classes[self.CLASS_DISCIPLINE],
                    loader.classes[self.CLASS_NUMBER]
                    )
                }

        self.pre_assignment: dict[int, int] = {
                class_id: self.professor_to_id[professor_alias]
                for class_id, professor_alias in zip(
                    loader.classes.index,
                    loader.classes[self.CLASS_PRE_ASSIGNED]
                    )
                if professor_alias != 0 and professor_alias in self.professor_to_id
                }

        self.professor_preference: dict[tuple[int, int], int] = {
                (
                    self.professor_to_id[professor_name], 
                    self.class_to_id[
                        class_num, 
                        self.discipline_to_id[discipline_name], 
                        self.semester_to_id[int(semester)]
                    ]
                ): preference
                for professor_name, semester, discipline_name, class_num, preference in zip(
                    loader.preferences[self.PREFERENCE_PROFESSOR],
                    loader.preferences[self.PREFERENCE_SEMESTER],
                    loader.preferences[self.PREFERENCE_DISCIPLINE],
                    loader.preferences[self.PREFERENCE_CLASS_NUMBER],
                    loader.preferences[self.PREFERENCE_VALUE]
                    )
                if professor_name in self.professor_to_id and 
                    (
                    class_num, 
                    self.discipline_to_id[discipline_name], 
                    self.semester_to_id[int(semester)]
                    ) in self.class_to_id
                }

    def _build_parameters(self) -> None:
        loader: DataLoader = self._loader

        # A_ps ∈ {0, 1} – 1 se o professor p está ativo no semestre s
        self.active: dict[tuple[int, int], int] = {
                (professor_id, semester_id): int(active)
                for semester_id in self.semester_to_id.values()
                for professor_id, active in zip(
                    loader.professors.index,
                    loader.professors[f"{self.PROFESSOR_ACTIVE} {self.id_to_semester[semester_id]}"],
                    )
                }

        # CH^(min)_ps – carga horária mínima do professor p no semestre s
        self.min_semester_workload: dict[tuple[int, int], int] = {
                (professor_id, semester_id): int(min_semester_workload)
                for semester_id in self.semester_to_id.values()
                for professor_id, min_semester_workload in zip(
                    loader.professors.index,
                    loader.professors[f"{self.PROFESSOR_MIN_WORKLOAD} {self.id_to_semester[semester_id]}"],
                    )
                }

        # CH^(min)_p – carga horária mínima anual do professor p
        self.min_annual_workload: dict[int, int] = {
                professor_id: sum(
                    int(min_semester_workload)
                    for (prof_id, _), min_semester_workload in self.min_semester_workload.items()
                    if prof_id == professor_id
                    )
                for professor_id in loader.professors.index
                }

        # E^(max)_p – carga horária excedente máxima anual do professor p
        self.max_annual_excess_workload: dict[int, int] = {
                professor_id: int(max_annual_excess_workload)
                for professor_id, max_annual_excess_workload in zip(
                    loader.professors.index,
                    loader.professors[self.PROFESSOR_MAX_EXCESS_WORKLOAD],
                    )
                }

        # U^(max)_p – desbalanceamento máximo permitido ao professor p
        self.max_imbalance: dict[int, int] = {
                professor_id: int(max_imbalance)
                for professor_id, max_imbalance in zip(
                    loader.professors.index,
                    loader.professors[self.PROFESSOR_MAX_IMBALANCE],
                    )
                }

        # CH_d – carga horária semanal da disciplina d
        self.discipline_workload: dict[int, int] = {
                discipline_id: int(discipline_workload)
                for discipline_id, discipline_workload in zip(
                    loader.disciplines.index,
                    loader.disciplines[self.DISCIPLINE_WORKLOAD],
                    )
                }

        # s(t) – semestre ao qual a turma t pertence
        self.classes_semesters: dict[int, int] = {
                class_id: self.semester_to_id[int(semester)]
                for class_id, semester in zip(loader.classes.index, loader.classes[self.CLASS_SEMESTER])
                }

        # d(t) – disciplina da turma t
        self.classes_disciplines: dict[int, int] = {
                class_id: self.discipline_to_id[discipline_from_class_alias(class_alias)]
                for class_id, class_alias in zip(loader.classes.index, loader.classes[self.CLASS_ALIAS])
                }

        # L_pd ∈ {0, 1} – professor p é apto a lecionar a disciplina d
        self.aptitude: dict[tuple[int, int], int] = {
                (
                    self.professor_to_id[professor_alias], 
                    self.discipline_to_id[discipline_alias]
                 ): int(loader.can_teach.loc[professor_alias, discipline_alias])
                for professor_alias in loader.can_teach.index
                for discipline_alias in loader.can_teach.columns
                }

        # W_tp ∈ {0, ..., 10} – peso da atribuição da turma t ao professor p
        self._compute_weights()

    def _compute_weights(self) -> None:
        loader: DataLoader = self._loader
        self.weights: dict[tuple[int, int], int] = {}
        weight: int
        preference: int
        semester_id: int
        discipline_id: int

        class_metadata: dict[int, tuple[str, int]] = {
            class_id: (
                self.id_to_discipline[self.id_to_class[class_id][1]],
                self.id_to_semester[self.id_to_class[class_id][2]]
            )
            for class_id in loader.classes.index
        }

        class_id_groups: dict[tuple[str, int], list] = defaultdict(list)
        for class_id in loader.classes.index:
            discipline_name, semester = class_metadata[class_id]
            class_id_groups[(discipline_name, semester)].append(class_id)

        for professor_id in loader.professors.index:
            for class_id in loader.classes.index:
                discipline_name, semester = class_metadata[class_id]
                
                preference = self.professor_preference.get((professor_id, class_id), 0)

                semester_id = self.semester_to_id[semester]
                if not self.active.get((professor_id, semester_id), 0):
                    weight = self.WEIGHT_ZERO
                elif class_id in self.pre_assignment:
                    if self.pre_assignment[class_id] == professor_id:
                        weight = self.WEIGHT_PRE_ASSIGNED
                    else:
                        weight = self.WEIGHT_ZERO
                elif preference > 0:
                    weight = max(preference, self.WEIGHT_MIN_PREFERENCE)
                else:
                    classes_ids = class_id_groups[(discipline_name, semester)]
                    
                    prefer_other_class = any(
                        self.professor_preference.get((professor_id, c_id), 0) > 0 
                        for c_id in classes_ids if c_id != class_id
                    )

                    if prefer_other_class:
                        weight = self.WEIGHT_MIN_PREFERENCE
                    else:
                        discipline_id = self.discipline_to_id[discipline_name]
                        weight = self.aptitude.get((professor_id, discipline_id), 0)

                self.weights[(class_id, professor_id)] = weight

    def print_sets(self, target: str = "all") -> None:
        self._printer.print_sets(target)

    def print_parameters(self, target: str = "all") -> None:
        self._printer.print_parameters(target)

