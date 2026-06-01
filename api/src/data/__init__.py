from os import _exit
import pandas as pd
from collections import defaultdict

from src.data.loader import IDataLoader
from src.data.printer import DataPrinter
from src.data.constants import Constants

class Data:
    def __init__(
            self, 
            loader: IDataLoader, 
            ) -> None:
        self._loader: IDataLoader = loader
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

        print("DISCIPLINES")
        print(self.disciplines.columns.tolist())

        print("PROFESSORS")
        print(self.professors.columns.tolist())

        print("CAN TEACH")
        print(self.can_teach.columns.tolist())

        print("CLASSES")
        print(self.classes.columns.tolist())

        print("PREFERENCES")
        print(self.preferences.columns.tolist())

    def _build_sets(self) -> None:
        loader: IDataLoader = self._loader

        self.semesters: list[int] = Constants.SEMESTERS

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
                    int(semester)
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
                    int(semester)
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
                        int(semester)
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
                    int(semester)
                    ) in self.class_to_id
                }

    def _build_parameters(self) -> None:
        loader: IDataLoader = self._loader

        # A_ps ∈ {0, 1} – 1 if professor p is active in semester s
        self.active: dict[tuple[int, int], int] = {
                (professor_id, semester): int(active)
                for semester in self.semesters
                for professor_id, active in zip(
                    loader.professors.index,
                    loader.professors[f"{Constants.PROFESSOR_ACTIVE} {semester}"],
                    )
                }

        # CH^(min)_ps – minimum workload of professor p in semester s
        self.min_semester_workload: dict[tuple[int, int], int] = {
                (professor_id, semester): int(min_semester_workload)
                for semester in self.semesters
                for professor_id, min_semester_workload in zip(
                    loader.professors.index,
                    loader.professors[f"{Constants.PROFESSOR_MIN_WORKLOAD} {semester}"],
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
                class_id: int(semester)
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
        loader: IDataLoader = self._loader
        self.weights: dict[tuple[int, int], int] = {}
        weight: int
        preference: int
        semester: int
        discipline_id: int

        # Lookup dictionary for classes' discipline and semester
        class_metadata: dict[int, tuple[str, int]] = {
            class_id: (
                self.id_to_discipline[self.id_to_class[class_id][1]],
                self.id_to_class[class_id][2]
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

                # If professor p is not active in semester s ...
                if not self.active.get((professor_id, semester), 0):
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
        loader: IDataLoader = self._loader

        # Lookup dictionary for classes in given semester
        classes_by_semester: dict[int, list[int]] = defaultdict(list)
        for class_id, semester in self.classes_semesters.items():
            classes_by_semester[semester].append(class_id)

        def weighted_workload(class_ids: list[int], professor_id: int) -> int:
            return sum(
                self.discipline_workload[self.classes_disciplines[class_id]]
                for class_id in class_ids
                if self.weights.get((class_id, professor_id), 0) > 0
                )

        # 1 - Total min annual workload <= total disciplines' workload
        total_min_annual_workload: int = sum(self.min_annual_workload.values())

        total_discipline_num_classes: pd.Series = (
            loader.disciplines[[
                f"{Constants.DISCIPLINE_NUMBER_OF_CLASSES} 1",
                f"{Constants.DISCIPLINE_NUMBER_OF_CLASSES} 2"
            ]].astype(int)
        ).sum(axis=1)

        total_discipline_workload: int = (
            loader.disciplines[Constants.DISCIPLINE_WORKLOAD]
            .multiply(total_discipline_num_classes)
            .sum().item()
        )

        if total_min_annual_workload > total_discipline_workload:
            print(
                f"DATA ERROR <1>: Total min annual workload ({total_min_annual_workload}) "
                f"exceeds total disciplines' workload ({total_discipline_workload})"
            )
            _exit(1)

        # 2 - Total disciplines' workload <= total min annual + max excess workload
        total_max_annual_excess_workload: int = sum(self.max_annual_excess_workload.values())
        upper_bound = total_min_annual_workload + total_max_annual_excess_workload

        if total_discipline_workload > upper_bound:
            print(
                f"DATA ERROR <2>: Total disciplines' workload ({total_discipline_workload}) "
                f"exceeds total min annual workload ({total_min_annual_workload}) "
                f"plus max excess workload ({total_max_annual_excess_workload}) "
                f"= {upper_bound}"
            )
            _exit(1)

        # 3 - Every class must have at least one professor with weight > 0
        for class_id in loader.classes.index:
            if not any(
                self.weights.get((class_id, p_id), 0) > 0
                for p_id in loader.professors.index
            ):
                print(f"DATA ERROR <3>: Class {class_id} has no professor with weight > 0")
                _exit(1)

        # For each professor ...
        for professor_id in loader.professors.index:
            professor_alias = self.id_to_professor[professor_id]

            # 4 - min annual workload <= total weighted workload across all classes
            total_annual = weighted_workload(list(loader.classes.index), professor_id)
            min_annual: int = self.min_annual_workload[professor_id]
            if min_annual > total_annual:
                print(
                    f"DATA ERROR <4>: Min annual workload of professor {professor_alias} "
                    f"({min_annual}) exceeds total weighted discipline workload ({total_annual})"
                )
                _exit(1)

            # 5 - (min semester workload - max imbalance) <= total weighted workload in semester
            max_imbalance: int = self.max_imbalance[professor_id]
            for semester, class_ids in classes_by_semester.items():
                if not self.active.get((professor_id, semester), 0):
                    continue
                total_semester = weighted_workload(class_ids, professor_id)
                min_semester: int = self.min_semester_workload[professor_id, semester]
                difference: int = min_semester - max_imbalance
                if difference > total_semester:
                    print(
                        f"DATA ERROR <5>: Min workload of professor {professor_alias} in semester "
                        f"{semester} ({min_semester}) minus max imbalance ({max_imbalance}) "
                        f"= {difference} exceeds total weighted workload in that semester ({total_semester})"
                    )
                    _exit(1)

            # 6 - Professor p can't reach his min annual workload
            possible_workload: int = sum(
                self.discipline_workload[self.classes_disciplines[t]] 
                for t in loader.classes.index 
                if self.weights[t, professor_id] > Constants.WEIGHT_ZERO
            )
            if possible_workload < min_annual:
                print(
                    f"DATA ERROR <6>: Professor {professor_alias} needs {min_annual}h, "
                    f"but only has {possible_workload}h of non-zero weight classes!"
                )

    def print_sets(self, target: str = "all") -> None:
        self._printer.print_sets(target)

    def print_parameters(self, target: str = "all") -> None:
        self._printer.print_parameters(target)

