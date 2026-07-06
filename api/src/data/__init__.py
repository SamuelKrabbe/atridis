from collections import defaultdict
from typing import Any, cast
import pandas as pd

from src.utils.exceptions import DataValidationError
from src.data.constants import Constants
from src.data.loader import IDataLoader

class Data:
    """
    Loads raw scheduling data and derives all indexes and parameters used by the solver.
    """

    def __init__(self, loader: IDataLoader) -> None:
        self._loader: IDataLoader = loader

        # Raw Data
        self.discs: pd.DataFrame = self._loader.discs
        self.profs: pd.DataFrame = self._loader.profs
        self.classes: pd.DataFrame = self._loader.classes
        self.prefs: pd.DataFrame = self._loader.prefs
        self.eligibility: pd.DataFrame = self._loader.eligibility

        self._build_indexes()
        self._build_params()
        self._validate_data()

    @staticmethod
    def _validate_unique_rows(
        df: pd.DataFrame, 
        subset: list[str], 
        entity_name: str
    ) -> None:
        """
        Uses Pandas to find duplicate rows based on a subset of columns.
        Raises an error with exact CSV line numbers (assuming Line 1 is header).
        """

        # keep=False flags ALL occurrences of a duplicate
        dup_mask = df.duplicated(subset=subset, keep=False)
        
        if not dup_mask.any():
            return

        duplicates_df = df[dup_mask]
        errors: list[str] = []

        for key, group in duplicates_df.groupby(subset, observed=False):
            # Map 0-based DataFrame index to 1-based CSV line numbers (Index 0 = Line 2)
            lines = [str(idx + 2) for idx in group.index]
            
            key_str = f"({', '.join(map(str, key))})" if isinstance(key, tuple) else str(key)
            
            errors.append(
                f"Duplicate {entity_name} '{key_str}' found on CSV lines: {', '.join(lines)}"
            )

        if errors:
            raise DataValidationError(errors)

    def _build_indexes(self) -> None:
        """
        Builds id<->alias lookup tables for profs, discs, 
        and classes, plus the professor preference map.
        """

        loader: IDataLoader = self._loader
        self.semesters: list[int] = [1, 2]

        self._validate_unique_rows(
            loader.profs, [Constants.PROF_ALIAS], "professor alias"
        )
        self._validate_unique_rows(
            loader.discs, [Constants.DISC_ALIAS], "discipline alias"
        )

        self.id_to_prof: dict[int, str] = loader.profs[Constants.PROF_ALIAS].to_dict()
        self.id_to_disc: dict[int, str] = loader.discs[Constants.DISC_ALIAS].to_dict()

        self.prof_to_id: dict[str, int] = {v: k for k, v in self.id_to_prof.items()}
        self.disc_to_id: dict[str, int] = {v: k for k, v in self.id_to_disc.items()}

        self._validate_unique_rows(
            loader.classes, 
            [Constants.CLASS_NUM, Constants.CLASS_DISC, Constants.CLASS_SEM], 
            "class (num, discipline, semester)"
        )

        self.id_to_class: dict[int, tuple[int, int, int]] = {
            class_id: (
                int(class_num),
                self.disc_to_id[str(disc_alias)],
                int(semester)
            )
            for class_id, semester, disc_alias, class_num in zip(
                loader.classes.index,
                loader.classes[Constants.CLASS_SEM],
                loader.classes[Constants.CLASS_DISC],
                loader.classes[Constants.CLASS_NUM]
            )
        }

        self.class_to_id: dict[tuple[int, int, int], int] = {
            v: k for k, v in self.id_to_class.items()
        }

        self.preassigned: dict[int, int] = {
            class_id: self.prof_to_id[prof_alias]
            for class_id, prof_alias in zip(
                loader.classes.index, 
                loader.classes[Constants.CLASS_PREASSIGNED]
            )
            if prof_alias != 0 and prof_alias in self.prof_to_id
        }

        self._validate_unique_rows(
            loader.prefs,
            [
                Constants.PREF_PROF, 
                Constants.PREF_SEM, 
                Constants.PREF_DISC, 
                Constants.PREF_CLASS_NUM
            ],
            "professor preference (prof, semester, discipline, class)"
        )

        self.prof_pref: dict[tuple[int, int], int] = {
            (
                self.prof_to_id[prof_name], 
                self.class_to_id[(class_num, self.disc_to_id[disc_alias], int(semester))]
            ): pref
            for prof_name, semester, disc_alias, class_num, pref in zip(
                loader.prefs[Constants.PREF_PROF],
                loader.prefs[Constants.PREF_SEM],
                loader.prefs[Constants.PREF_DISC],
                loader.prefs[Constants.PREF_CLASS_NUM],
                loader.prefs[Constants.PREF_VALUE]
            )
            if prof_name in self.prof_to_id and 
            (class_num, self.disc_to_id[disc_alias], int(semester)) in self.class_to_id
        }

    def _build_params(self) -> None:
        """
        Derives all solver parameters (capacities, loads, eligibility, assignment weights) 
        from the raw data and indexes.
        """

        loader: IDataLoader = self._loader

        # TO^(max)_def ∈ N – maximum annual teaching overload [default]
        self.TO_max_def: int = int(loader.default_max_TO)

        # ∆^(max)_def ∈ N – maximum imbalance [default]
        self.DELTA_max_def: int = int(loader.default_max_DELTA)

        # DR^(max)_def ∈ N – maximum discipline repetition per year [default]
        self.DR_max_def: int = int(loader.default_max_DR)

        # PDS^(max)_def ∈ N – maximum PDS repetition per semester [default]
        self.PDS_max_def: int = int(loader.default_max_PDS)

        # A_ps ∈ {0, 1} – 1 if professor p is active in semester s
        self.A_ps: dict[tuple[int, int], int] = {
            (int(cast(Any, prof_id)), semester): int(cast(Any, active))
            for semester in self.semesters
            for prof_id, active in loader.profs[f"{Constants.PROF_ACTIVE} {semester}"].items()
        }

        # STL^(min)_ps – minimum semester teaching load of professor p in semester s
        self.STL_min_ps: dict[tuple[int, int], int] = {
            (int(cast(Any, prof_id)), semester): int(cast(Any, min_STL))
            for semester in self.semesters
            for prof_id, min_STL in loader.profs[f"{Constants.PROF_MIN_TL} {semester}"].items()
        }

        # ATL^(min)_p – minimum annual teaching load of professor p
        self.ATL_min_p: dict[int, int] = {
            prof_id: sum(
                int(min_STL)
                for (_prof_id, _), min_STL in self.STL_min_ps.items()
                if _prof_id == prof_id
            )
            for prof_id in loader.profs.index
        }

        # TO^(max)_p – maximum annual teaching overload of professor p
        self.TO_max_p: dict[int, int] = loader.profs[Constants.PROF_MAX_TO].astype(int).to_dict()

        # ∆^(max)_p – maximum imbalance allowed for professor p
        self.DELTA_max_p: dict[int, int] = loader.profs[Constants.PROF_MAX_DELTA].astype(int).to_dict()

        # DR^(max)_p ∈ N – maximum discipline repetition per year allowed for professor p
        self.DR_max_p: dict[int, int] = (
            loader.profs[Constants.PROF_MAX_DR]
            .astype(int)
            .to_dict()
        )  

        # H_d – weekly contact hours of discipline d
        self.H_d: dict[int, int] = loader.discs[Constants.DISC_H].astype(int).to_dict()

        # s(c) – semester to which class c belongs
        self.s_c: dict[int, int] = loader.classes[Constants.CLASS_SEM].astype(int).to_dict()

        # d(c) – discipline to which class c belongs
        self.d_c: dict[int, int] = cast(
            Any,
            loader.classes[Constants.CLASS_DISC]
            .map(cast(Any, self.disc_to_id))
            .to_dict()
        )

        # E_pd ∈ {0, 1} – 1 if professor p is eligible to teach discipline d
        self.E_pd: dict[tuple[int, int], int] = {
            (
                self.prof_to_id[str(prof_alias)], 
                self.disc_to_id[str(disc_alias)]
            ): int(val)
            for prof_alias, row in loader.eligibility.iterrows()
            for disc_alias, val in row.items()
        }

        # W_cp ∈ {0, ..., 10} – assignment weight of class c to professor p
        self.W_cp: dict[tuple[int, int], int] = {}
        weight: int
        pref: int
        semester: int
        disc_id: int

        # Lookup dictionary for classes' discipline and semester
        class_metadata: dict[int, tuple[str, int]] = {
            class_id: (
                self.id_to_disc[self.id_to_class[class_id][1]],
                self.id_to_class[class_id][2]
            )
            for class_id in loader.classes.index
        }

        # Lookup dictionary for classes of the same discipline and semester
        class_id_groups: dict[tuple[str, int], list] = defaultdict(list)
        for class_id in loader.classes.index:
            disc_name, semester = class_metadata[class_id]
            class_id_groups[(disc_name, semester)].append(class_id)

        # For each professor ...
        for prof_id in loader.profs.index:
            # and each class
            for class_id in loader.classes.index:

                # Get professor's p preference for class c and it's metadata
                pref = self.prof_pref.get((prof_id, class_id), 0)
                disc_name, semester = class_metadata[class_id]

                # If professor p is not active in semester s ...
                if not self.A_ps.get((prof_id, semester), 0):
                    # then class c is not assigned to professor p
                    weight = Constants.WEIGHT_ZERO

                # Else, if class c has a professor assigned to itself ...
                elif class_id in self.preassigned:
                    # and this assined professor is professor p ...
                    if self.preassigned[class_id] == prof_id:
                        # then class c is assigned to professor p,
                        # even if professor p can't teach it ...
                        weight = Constants.WEIGHT_PREASSIGNED
                    else:
                        # otherwise, class c is not assigned to professor p
                        weight = Constants.WEIGHT_ZERO

                # Else, if professor p "chose" class c ... 
                elif pref > 0:
                    # then class c is assigned to professor p, 
                    # even if professor p can't teach it ...
                    weight = max(pref, Constants.WEIGHT_MIN_PREF)

                # Else ...
                else:
                    classes_ids = class_id_groups[(disc_name, semester)]
                    
                    prefer_other_class = any(
                        self.prof_pref.get((prof_id, _class_id), 0) > 0 
                        for _class_id in classes_ids if _class_id != class_id
                    )

                    # if professor p "chose" another class from the same discipline in semester s ...
                    if prefer_other_class:
                        # class c might be assigned to professor p,
                        # even if he doesn't prefer it ...
                        weight = Constants.WEIGHT_MIN_PREF
                    else:
                        # otherwise, class c can be assigned to professor p if he can teach it
                        disc_id = self.disc_to_id[disc_name]
                        weight = self.E_pd.get((prof_id, disc_id), 0)

                self.W_cp[(class_id, prof_id)] = weight

    def _validate_data(self) -> None:
        """
        Runs validation checks (V1-V5) on the built parameters 
        to catch infeasible or contradictory input data early.
        """

        loader: IDataLoader = self._loader
        errors: list[str] = []

        classes_by_semester: dict[int, list[int]] = defaultdict(list)
        for class_id, semester in self.s_c.items():
            classes_by_semester[semester].append(class_id)

        def weighted_H(class_ids: list[int], prof_id: int) -> int:
            return sum(
                self.H_d[self.d_c[class_id]]
                for class_id in class_ids
                if self.W_cp.get((class_id, prof_id), 0) > Constants.WEIGHT_ZERO
            )

        total_min_ATL: int = sum(self.ATL_min_p.values())
        total_disc_h: int = sum(
            self.H_d[self.d_c[class_id]] 
            for class_id in loader.classes.index
        )

        # (V1) Total Minimum Annual Teaching Load vs Total Available Contact Hours
        # Verifies that the total required minimum annual teaching load of all professors 
        # is less than or equal to the total contact hours offered across all classes.
        if total_min_ATL > total_disc_h:
            errors.append(
                f"Validation (V1) Failed: Total minimum annual teaching load of all professors "
                f"({total_min_ATL} hrs) exceeds the total contact hours of all classes "
                f"({total_disc_h} hrs). The system is under-demanded."
            )

        # (V2) Total Contact Hours vs Total Max Potential Capacity
        # Verifies that the total contact hours of all classes do not exceed 
        # the absolute maximum capacity of the professors (Min ATL + Max TO).
        total_max_TO: int = sum(self.TO_max_p.values())
        abs_max_TL = total_min_ATL + total_max_TO
        if total_disc_h > abs_max_TL:
            errors.append(
                f"Validation (V2) Failed: Total contact hours of all classes ({total_disc_h} hrs) "
                f"exceeds the maximum possible capacity of the professors ({abs_max_TL} hrs, calculated as "
                f"total minimum annual teaching load [{total_min_ATL} hrs] + total maximum teaching overload "
                f"[{total_max_TO} hrs]). The system is over-demanded."
            )

        # (V3) class Assignability Check
        # Verifies that every single class has at least one eligible professor 
        # with an assignment weight greater than zero.
        for class_id in loader.classes.index:
            if not any(
                self.W_cp.get((class_id, _prof_id), 0) > 0
                for _prof_id in loader.profs.index
            ):
                errors.append(
                    f"Validation (V3) Failed: class ID '{class_id}' has no eligible professor "
                    f"with a preference weight greater than zero. It cannot be assigned."
                )

        for prof_id in loader.profs.index:
            prof_alias = self.id_to_prof[prof_id]

            # (V4) Individual Annual Capability Check
            # Verifies that each professor has enough eligible classes available 
            # (where weight > 0) to potentially fulfill their minimum annual teaching load (ATL_min).
            total_possible_ATL = weighted_H(list(loader.classes.index), prof_id)
            min_ATL: int = self.ATL_min_p[prof_id]
            if min_ATL > total_possible_ATL:
                errors.append(
                    f"Validation (V4) Failed: Professor '{prof_alias}' has a minimum annual teaching load "
                    f"requirement ({min_ATL} hrs) that exceeds the total contact hours of all classes "
                    f"they are eligible to teach ({total_possible_ATL} hrs)."
                )

            # (V5) Individual Semester Capability Considering Max Imbalance
            # Verifies that for each active semester, the professor's minimum semester teaching
            # load (STL_min) minus their maximum allowed imbalance (DELTA_max) does not 
            # exceed the total contact hours of classes available to them in that specific semester.
            max_DELTA: int = self.DELTA_max_p[prof_id]
            for semester, class_ids in classes_by_semester.items():
                if not self.A_ps.get((prof_id, semester), 0):
                    continue

                total_possible_STL = weighted_H(class_ids, prof_id)
                min_STL: int = self.STL_min_ps[prof_id, semester]
                difference: int = min_STL - max_DELTA
                if difference > total_possible_STL:
                    errors.append(
                        f"Validation (V5) Failed: For professor '{prof_alias}' in semester {semester}, "
                        f"the required math bound ({difference} hrs, calculated as minimum semester "
                        f"teaching load [{min_STL} hrs] - maximum imbalance [{max_DELTA} hrs]) "
                        f"exceeds the total contact hours of classes available for them in this "
                        f"semester ({total_possible_STL} hrs)."
                    )

        if errors:
            raise DataValidationError(errors)

