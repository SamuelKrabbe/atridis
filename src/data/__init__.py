from os import _exit
import pandas as pd
from pathlib import Path
from collections import defaultdict

from src.data.loader import DataLoader
from src.data.printer import DataPrinter
from src.data.constants import Constants

class Data:
    def __init__(
            self, 
            data_dir: Path, 
            max_excess_workload: float = Constants.DEFAULT_MAX_EXCESS_WORKLOAD, 
            max_imbalance: float = Constants.DEFAULT_MAX_IMBALANCE
            ) -> None:
        self._loader: DataLoader = DataLoader(data_dir, max_excess_workload, max_imbalance)
        self._build_sets()
        self._build_parameters()
        self._verify_data()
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

        self.semester_to_id: dict[int, int] = Constants.SEMESTERS
        self.id_to_semester: dict[int, int] = {v: k for k, v in Constants.SEMESTERS.items()}

        self.professor_to_id: dict[str, int] = {
                professor_alias: int(professor_id) 
                for professor_id, professor_alias in zip(
                    loader.professors.index,
                    loader.professors[Constants.PROFESSOR_ALIAS]
                    )
                }
        self.id_to_professor: dict[int, str] = {
                int(professor_id): professor_alias 
                for professor_id, professor_alias in zip(
                    loader.professors.index,
                    loader.professors[Constants.PROFESSOR_ALIAS]
                    )
                }
        
        # for professor_id, alias, name in zip(
        #     loader.professors.index, 
        #     loader.professors[self.PROFESSOR_ALIAS], 
        #     loader.professors[self.PROFESSOR_NAME]
        # ):
        #     prof_id: int = int(professor_id)
        #     self.professor_to_id[str(alias)] = prof_id
        #     self.professor_to_id[str(name)] = prof_id
        #     self.id_to_professor[prof_id] = str(alias)

        self.discipline_to_id: dict[str, int] = {
                discipline_alias: int(discipline_id) 
                for discipline_id, discipline_alias in zip(
                    loader.disciplines.index,
                    loader.disciplines[Constants.DISCIPLINE_ALIAS]
                    )
                }
        self.id_to_discipline: dict[int, str] = {
                int(discipline_id): discipline_alias 
                for discipline_id, discipline_alias in zip(
                    loader.disciplines.index,
                    loader.disciplines[Constants.DISCIPLINE_ALIAS]
                    )
                }
        
        # for discipline_id, alias, name in zip(
        #     loader.disciplines.index, 
        #     loader.disciplines[self.DISCIPLINE_ALIAS], 
        #     loader.disciplines[self.DISCIPLINE_NAME]
        # ):
        #     disc_id: int = int(discipline_id)
        #     self.discipline_to_id[str(alias)] = disc_id
        #     self.discipline_to_id[str(name)] = disc_id
        #     self.id_to_discipline[disc_id] = str(alias)

        self.class_to_id: dict[tuple[int, int, int], int] = {
                (
                    int(class_num),
                    self.discipline_to_id[str(discipline_name)],
                    self.semester_to_id[int(semester)]
                ): int(class_id)
                for class_id, semester, discipline_name, class_num in zip(
                    loader.classes.index,
                    loader.classes[Constants.CLASS_SEMESTER],
                    loader.classes[Constants.CLASS_DISCIPLINE],
                    loader.classes[Constants.CLASS_NUMBER]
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
                    loader.classes[Constants.CLASS_SEMESTER],
                    loader.classes[Constants.CLASS_DISCIPLINE],
                    loader.classes[Constants.CLASS_NUMBER]
                    )
                }

        self.pre_assignment: dict[int, int] = {
                class_id: self.professor_to_id[professor_alias]
                for class_id, professor_alias in zip(
                    loader.classes.index,
                    loader.classes[Constants.CLASS_PRE_ASSIGNED]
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
                    loader.preferences[Constants.PREFERENCE_PROFESSOR],
                    loader.preferences[Constants.PREFERENCE_SEMESTER],
                    loader.preferences[Constants.PREFERENCE_DISCIPLINE],
                    loader.preferences[Constants.PREFERENCE_CLASS_NUMBER],
                    loader.preferences[Constants.PREFERENCE_VALUE]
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

        # A_ps ∈ {0, 1} – 1 if professor p is active in semester s
        self.active: dict[tuple[int, int], int] = {
                (professor_id, semester_id): int(active)
                for semester_id in self.semester_to_id.values()
                for professor_id, active in zip(
                    loader.professors.index,
                    loader.professors[f"{Constants.PROFESSOR_ACTIVE} {self.id_to_semester[semester_id]}"],
                    )
                }

        # CH^(min)_ps – minimum workload of professor p in semester s
        self.min_semester_workload: dict[tuple[int, int], int] = {
                (professor_id, semester_id): int(min_semester_workload)
                for semester_id in self.semester_to_id.values()
                for professor_id, min_semester_workload in zip(
                    loader.professors.index,
                    loader.professors[f"{Constants.PROFESSOR_MIN_WORKLOAD} {self.id_to_semester[semester_id]}"],
                    )
                }

        # CH^(min)_p – minimum annual workload of professor p
        self.min_annual_workload: dict[int, int] = {
                professor_id: sum(
                    int(min_semester_workload)
                    for (prof_id, _), min_semester_workload in self.min_semester_workload.items()
                    if prof_id == professor_id
                    )
                for professor_id in loader.professors.index
                }

        # E^(max)_p – maximum annual excess workload of professor p
        self.max_annual_excess_workload: dict[int, int] = {
                professor_id: int(max_annual_excess_workload)
                for professor_id, max_annual_excess_workload in zip(
                    loader.professors.index,
                    loader.professors[Constants.PROFESSOR_MAX_EXCESS_WORKLOAD],
                    )
                }

        # U^(max)_p – maximum imbalance allowed to professor p
        self.max_imbalance: dict[int, int] = {
                professor_id: int(max_imbalance)
                for professor_id, max_imbalance in zip(
                    loader.professors.index,
                    loader.professors[Constants.PROFESSOR_MAX_IMBALANCE],
                    )
                }

        # CH_d – weekly workload of discipline d
        self.discipline_workload: dict[int, int] = {
                discipline_id: int(discipline_workload)
                for discipline_id, discipline_workload in zip(
                    loader.disciplines.index,
                    loader.disciplines[Constants.DISCIPLINE_WORKLOAD],
                    )
                }

        # s(t) – semester of class t
        self.classes_semesters: dict[int, int] = {
                class_id: self.semester_to_id[int(semester)]
                for class_id, semester in zip(loader.classes.index, loader.classes[Constants.CLASS_SEMESTER])
                }

        # d(t) – discipline of class t
        self.classes_disciplines: dict[int, int] = {
                class_id: self.discipline_to_id[discipline_alias]
                for class_id, discipline_alias in zip(loader.classes.index, loader.classes[Constants.CLASS_DISCIPLINE])
                }

        # L_pd ∈ {0, 1} – professor p is qualified to teach discipline d.
        self.aptitude: dict[tuple[int, int], int] = {
                (
                    self.professor_to_id[professor_alias], 
                    self.discipline_to_id[discipline_alias]
                 ): int(loader.can_teach.loc[professor_alias, discipline_alias])
                for professor_alias in loader.can_teach.index
                for discipline_alias in loader.can_teach.columns
                }

        # W_tp ∈ {0, ..., 10} – assignment weight of class t to professor p
        self._compute_weights()

    def _compute_weights(self) -> None:
        loader: DataLoader = self._loader
        self.weights: dict[tuple[int, int], int] = {}
        weight: int
        preference: int
        semester_id: int
        discipline_id: int

        # Local cache for efficiency
        class_metadata: dict[int, tuple[str, int]] = {
            class_id: (
                self.id_to_discipline[self.id_to_class[class_id][1]],
                self.id_to_semester[self.id_to_class[class_id][2]]
            )
            for class_id in loader.classes.index
        }

        # Lookup dictionary for classes of the same discipline and semester
        class_id_groups: dict[tuple[str, int], list] = defaultdict(list)
        for class_id in loader.classes.index:
            discipline_name, semester = class_metadata[class_id]
            class_id_groups[(discipline_name, semester)].append(class_id)

        # For each professor ...
        for professor_id in loader.professors.index:
            # and each class
            for class_id in loader.classes.index:

                # Get professor's p preference for class t and it's  metadata
                preference = self.professor_preference.get((professor_id, class_id), 0)
                discipline_name, semester = class_metadata[class_id]
                semester_id = self.semester_to_id[semester]

                # If professor p is not active in semester s ...
                if not self.active.get((professor_id, semester_id), 0):
                    # then class t is not assigned to professor p
                    weight = Constants.WEIGHT_ZERO

                # Else, if class t has a professor assigned to itself ...
                elif class_id in self.pre_assignment:
                    # and this assined professor is professor p ...
                    if self.pre_assignment[class_id] == professor_id:
                        # then class t is assigned to professor p,
                        # even if professor p can't teach it ...
                        weight = Constants.WEIGHT_PRE_ASSIGNED
                    else:
                        # otherwise, class t is not assigned to professor p
                        weight = Constants.WEIGHT_ZERO

                # Else, if professor p "chose" class t ... 
                elif preference > 0:
                    # then class t is assigned to professor p, 
                    # even if professor p can't teach it ...
                    weight = max(preference, Constants.WEIGHT_MIN_PREFERENCE)

                # Else ...
                else:
                    classes_ids = class_id_groups[(discipline_name, semester)]
                    
                    prefer_other_class = any(
                        self.professor_preference.get((professor_id, c_id), 0) > 0 
                        for c_id in classes_ids if c_id != class_id
                    )

                    # if professor p "chose" another class from the same discipline in semester s ...
                    if prefer_other_class:
                        # class t might be assigned to professor p,
                        # even if he doesn't prefer it ...
                        weight = Constants.WEIGHT_MIN_PREFERENCE
                    else:
                        # otherwise, class t can be assigned to professor p if he can teach it
                        discipline_id = self.discipline_to_id[discipline_name]
                        weight = self.aptitude.get((professor_id, discipline_id), 0)

                self.weights[(class_id, professor_id)] = weight

    def _verify_data(self) -> None:
        loader: DataLoader = self._loader

        # All classes have at least one professor with a weight greater than zero.
        for class_id in loader.classes.index:
            if not any(
                self.weights.get((class_id, professor_id), 0) > 0 
                for professor_id in loader.professors.index
            ):
                print(f"ERROR: Class {class_id} has not a single professor with a weight greater than zero")
                _exit(1)

        # For each professor, the professor's minimum annual workload is less than or equal to the 
        # total disciplines' workload with a weight greater than 0 for the professor
        total_discipline_workload_weight_greater_than_zero: int

        for professor_id in loader.professors.index:
            total_discipline_workload_weight_greater_than_zero = 0

            for class_id in loader.classes.index:
                if self.weights.get((class_id, professor_id), 0) > 0:
                    _, discipline_id, _ = self.id_to_class[class_id] 
                    total_discipline_workload_weight_greater_than_zero += int(
                            loader.disciplines.loc[discipline_id, Constants.DISCIPLINE_WORKLOAD]
                            )

            min_annual_workload: int = self.min_annual_workload[professor_id]

            if min_annual_workload > total_discipline_workload_weight_greater_than_zero:
                print(f"ERROR: The minimum annual workload of professor {self.id_to_professor[professor_id]} ({min_annual_workload}) is greater than the total disciplines' workload with a weight greater than 0 for the professor ({total_discipline_workload_weight_greater_than_zero})")
                _exit(1)

        # For each professor and each semester, the professor's minimum annual workload in the semester 
        # minus the professor's maximum imbalance is less than or equal to the total disciplines' workload 
        # in the semester's classes with a weight greater than 0 for the professor
        for professor_id in loader.professors.index:
            for semester_id in self.semester_to_id.values():
                total_discipline_workload_weight_greater_than_zero = 0

                for class_id in loader.classes.index:
                    _, _, s_id = self.id_to_class[class_id]
                    if self.weights.get((class_id, professor_id), 0) > 0 and s_id == semester_id:
                        _, discipline_id, _ = self.id_to_class[class_id] 
                        total_discipline_workload_weight_greater_than_zero += int(
                                loader.disciplines.loc[discipline_id, Constants.DISCIPLINE_WORKLOAD]
                                )

                min_annual_workload: int = self.min_annual_workload[professor_id]
                max_imbalance: int = self.max_imbalance[professor_id]
                difference: int = min_annual_workload - max_imbalance

                if difference > total_discipline_workload_weight_greater_than_zero:
                    print(f"ERROR: The minimum annual workload of professor {self.id_to_professor[professor_id]} ({min_annual_workload}) minus the maximum imbalance for the professor ({max_imbalance}) = {difference} is greater than the total disciplines' workload in the semester's {self.id_to_semester[semester_id]} classes with a weight greater than 0 for the professor ({total_discipline_workload_weight_greater_than_zero})")
                    _exit(1)

    def print_sets(self, target: str = "all") -> None:
        self._printer.print_sets(target)

    def print_parameters(self, target: str = "all") -> None:
        self._printer.print_parameters(target)

