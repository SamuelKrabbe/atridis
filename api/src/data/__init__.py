from collections import defaultdict
from typing import Any, cast
import pandas as pd

from src.utils.exceptions import DataValidationError
from src.data.constants import Constants
from src.data.loader import IDataLoader

class Data:
    def __init__(self, loader: IDataLoader) -> None:
        self._loader: IDataLoader = loader

        # Raw Data
        self.discs: pd.DataFrame = self._loader.discs
        self.profs: pd.DataFrame = self._loader.profs
        self.sections: pd.DataFrame = self._loader.sections
        self.prefs: pd.DataFrame = self._loader.prefs
        self.eligibility: pd.DataFrame = self._loader.eligibility

        self._build_sets()
        self._build_parameters()
        self._verify_data()

    def _build_sets(self) -> None:
        loader: IDataLoader = self._loader

        self.semesters: list[int] = [1, 2]

        self.prof_to_id: dict[str, int] = {
                prof_alias: int(prof_id) 
                for prof_id, prof_alias in zip(
                    loader.profs.index,
                    loader.profs[Constants.PROF_ALIAS]
                    )
                }
        self.id_to_prof: dict[int, str] = {
                int(prof_id): prof_alias 
                for prof_id, prof_alias in zip(
                    loader.profs.index,
                    loader.profs[Constants.PROF_ALIAS]
                    )
                }
        
        self.disc_to_id: dict[str, int] = {
                disc_alias: int(disc_id) 
                for disc_id, disc_alias in zip(
                    loader.discs.index,
                    loader.discs[Constants.DISC_ALIAS]
                    )
                }
        self.id_to_disc: dict[int, str] = {
                int(disc_id): disc_alias 
                for disc_id, disc_alias in zip(
                    loader.discs.index,
                    loader.discs[Constants.DISC_ALIAS]
                    )
                }
        
        self.section_to_id: dict[tuple[int, int, int], int] = {
                (
                    int(section_num),
                    self.disc_to_id[str(disc_name)],
                    int(semester)
                ): int(section_id)
                for section_id, semester, disc_name, section_num in zip(
                    loader.sections.index,
                    loader.sections[Constants.SECTION_SEM],
                    loader.sections[Constants.SECTION_DISC],
                    loader.sections[Constants.SECTION_NUM]
                    )
                }

        self.id_to_section: dict[int, tuple[int, int, int]] = {
                section_id: (
                    int(section_num),
                    self.disc_to_id[str(disc_name)],
                    int(semester)
                )
                for section_id, semester, disc_name, section_num in zip(
                    loader.sections.index,
                    loader.sections[Constants.SECTION_SEM],
                    loader.sections[Constants.SECTION_DISC],
                    loader.sections[Constants.SECTION_NUM]
                    )
                }

        self.preassigned: dict[int, int] = {
                section_id: self.prof_to_id[prof_alias]
                for section_id, prof_alias in zip(
                    loader.sections.index,
                    loader.sections[Constants.SECTION_PREASSIGNED]
                    )
                if prof_alias != 0 and prof_alias in self.prof_to_id
                }

        self.prof_pref: dict[tuple[int, int], int] = {
                (
                    self.prof_to_id[prof_name], 
                    self.section_to_id[
                        section_num, 
                        self.disc_to_id[disc_name], 
                        int(semester)
                    ]
                ): pref
                for prof_name, semester, disc_name, section_num, pref in zip(
                    loader.prefs[Constants.PREF_PROF],
                    loader.prefs[Constants.PREF_SEM],
                    loader.prefs[Constants.PREF_DISC],
                    loader.prefs[Constants.PREF_SECTION_NUM],
                    loader.prefs[Constants.PREF_VALUE]
                    )
                if prof_name in self.prof_to_id and 
                    (
                    section_num, 
                    self.disc_to_id[disc_name], 
                    int(semester)
                    ) in self.section_to_id
                }

    def _build_parameters(self) -> None:
        loader: IDataLoader = self._loader

        # TO^(max)_def ∈ N – default maximum annual teaching overload
        self.TO_max_def: int = int(loader.default_max_TO)

        # ∆^(max)_def ∈ N – default maximum imbalance
        self.DELTA_max_def: int = int(loader.default_max_DELTA)

        # DR^(max)_def ∈ N – default maximum discipline repetition per year
        self.DR_max_def: int = int(loader.default_max_DR)

        # PDS^(max)_def ∈ N – default maximum PDS repetition per semester
        self.PDS_max_def: int = int(loader.default_max_PDS)

        # DR^(max)_p ∈ N – maximum discipline repetition per year allowed for professor p
        self.DR_max_p: dict[int, int] = (
            loader.profs[Constants.PROF_MAX_DR]
            .astype(int)
            .to_dict()
        )  

        # A_pm ∈ {0, 1} – 1 if professor p is active in semester m
        self.A_pm: dict[tuple[int, int], int] = {
            (int(cast(Any, prof_id)), semester): int(cast(Any, active))
            for semester in self.semesters
            for prof_id, active in loader.profs[f"{Constants.PROF_ACTIVE} {semester}"].items()
        }

        # STL^(min)_pm – minimum semester teaching load of professor p in semester m
        self.STL_min_pm: dict[tuple[int, int], int] = {
            (int(cast(Any, prof_id)), semester): int(cast(Any, min_STL))
            for semester in self.semesters
            for prof_id, min_STL in loader.profs[f"{Constants.PROF_MIN_TL} {semester}"].items()
        }

        # ATL^(min)_p – minimum annual teaching load of professor p
        self.ATL_min_p: dict[int, int] = {
            prof_id: sum(
                int(min_STL)
                for (_prof_id, _), min_STL in self.STL_min_pm.items()
                if _prof_id == prof_id
            )
            for prof_id in loader.profs.index
        }

        # TO^(max)_p – maximum annual teaching overload of professor p
        self.TO_max_p: dict[int, int] = loader.profs[Constants.PROF_MAX_TO].astype(int).to_dict()

        # ∆^(max)_p – maximum imbalance allowed for professor p
        self.DELTA_max_p: dict[int, int] = loader.profs[Constants.PROF_MAX_DELTA].astype(int).to_dict()

        # H_d – weekly contact hours of discipline d
        self.H_d: dict[int, int] = loader.discs[Constants.DISC_H].astype(int).to_dict()

        # m(t) – semester to which section t belongs
        self.m_t: dict[int, int] = loader.sections[Constants.SECTION_SEM].astype(int).to_dict()

        # d(t) – discipline to which section t belongs
        self.d_t: dict[int, int] = cast(
            Any,
            loader.sections[Constants.SECTION_DISC]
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

        # W_tp ∈ {0, ..., 10} – assignment weight of section t to professor p
        self.W_tp: dict[tuple[int, int], int] = {}
        weight: int
        pref: int
        semester: int
        disc_id: int

        # Lookup dictionary for sections' discipline and semester
        section_metadata: dict[int, tuple[str, int]] = {
            section_id: (
                self.id_to_disc[self.id_to_section[section_id][1]],
                self.id_to_section[section_id][2]
            )
            for section_id in loader.sections.index
        }

        # Lookup dictionary for sections of the same discipline and semester
        section_id_groups: dict[tuple[str, int], list] = defaultdict(list)
        for section_id in loader.sections.index:
            disc_name, semester = section_metadata[section_id]
            section_id_groups[(disc_name, semester)].append(section_id)

        # For each professor ...
        for prof_id in loader.profs.index:
            # and each section
            for section_id in loader.sections.index:

                # Get professor's p preference for section t and it's metadata
                pref = self.prof_pref.get((prof_id, section_id), 0)
                disc_name, semester = section_metadata[section_id]

                # If professor p is not active in semester s ...
                if not self.A_pm.get((prof_id, semester), 0):
                    # then section t is not assigned to professor p
                    weight = Constants.WEIGHT_ZERO

                # Else, if section t has a professor assigned to itself ...
                elif section_id in self.preassigned:
                    # and this assined professor is professor p ...
                    if self.preassigned[section_id] == prof_id:
                        # then section t is assigned to professor p,
                        # even if professor p can't teach it ...
                        weight = Constants.WEIGHT_PREASSIGNED
                    else:
                        # otherwise, section t is not assigned to professor p
                        weight = Constants.WEIGHT_ZERO

                # Else, if professor p "chose" section t ... 
                elif pref > 0:
                    # then section t is assigned to professor p, 
                    # even if professor p can't teach it ...
                    weight = max(pref, Constants.WEIGHT_MIN_PREF)

                # Else ...
                else:
                    sections_ids = section_id_groups[(disc_name, semester)]
                    
                    prefer_other_section = any(
                        self.prof_pref.get((prof_id, _section_id), 0) > 0 
                        for _section_id in sections_ids if _section_id != section_id
                    )

                    # if professor p "chose" another section from the same discipline in semester s ...
                    if prefer_other_section:
                        # section t might be assigned to professor p,
                        # even if he doesn't prefer it ...
                        weight = Constants.WEIGHT_MIN_PREF
                    else:
                        # otherwise, section t can be assigned to professor p if he can teach it
                        disc_id = self.disc_to_id[disc_name]
                        weight = self.E_pd.get((prof_id, disc_id), 0)

                self.W_tp[(section_id, prof_id)] = weight

    def _verify_data(self) -> None:
            loader: IDataLoader = self._loader
            errors: list[str] = []

            sections_by_semester: dict[int, list[int]] = defaultdict(list)
            for section_id, semester in self.m_t.items():
                sections_by_semester[semester].append(section_id)

            def weighted_TL(section_ids: list[int], prof_id: int) -> int:
                return sum(
                    self.H_d[self.d_t[section_id]]
                    for section_id in section_ids
                    if self.W_tp.get((section_id, prof_id), 0) > Constants.WEIGHT_ZERO
                )

            total_min_ATL: int = sum(self.ATL_min_p.values())
            total_disc_h: int = sum(
                self.H_d[self.d_t[section_id]] 
                for section_id in loader.sections.index
            )

            # (V1) Total minimum annual teaching load vs Total available section hours
            # Verifies that the total required minimum annual teaching load of all professors 
            # is less than or equal to the total contact hours offered across all sections.
            if total_min_ATL > total_disc_h:
                errors.append(
                    f"Verification (V1) Failed: Total minimum annual teaching load of all professors "
                    f"({total_min_ATL} hrs) exceeds the total contact hours of all sections "
                    f"({total_disc_h} hrs). The system is under-demanded."
                )

            # (V2) Total section hours vs Total maximum potential capacity
            # Verifies that the total contact hours of all sections do not exceed 
            # the absolute maximum capacity of the professors (Min ATL + Max TO).
            total_max_TO: int = sum(self.TO_max_p.values())
            upper_bound = total_min_ATL + total_max_TO
            if total_disc_h > upper_bound:
                errors.append(
                    f"Verification (V2) Failed: Total contact hours of all sections ({total_disc_h} hrs) "
                    f"exceeds the maximum possible capacity of the professors ({upper_bound} hrs, calculated as "
                    f"total minimum annual teaching load [{total_min_ATL} hrs] + total maximum teaching overload "
                    f"[{total_max_TO} hrs]). The system is over-demanded."
                )

            # (V3) Section assignability check
            # Verifies that every single section has at least one eligible professor 
            # with an assignment weight greater than zero.
            for section_id in loader.sections.index:
                if not any(
                    self.W_tp.get((section_id, p_id), 0) > 0
                    for p_id in loader.profs.index
                ):
                    errors.append(
                        f"Verification (V3) Failed: Section ID '{section_id}' has no eligible professor "
                        f"with a preference weight greater than zero. It cannot be assigned."
                    )

            for prof_id in loader.profs.index:
                prof_alias = self.id_to_prof[prof_id]

                # (V4) Individual annual capability check
                # Verifies that each professor has enough eligible sections available 
                # (where weight > 0) to potentially fulfill their minimum annual teaching load (ATL_min).
                total_ATL = weighted_TL(list(loader.sections.index), prof_id)
                min_ATL: int = self.ATL_min_p[prof_id]
                if min_ATL > total_ATL:
                    errors.append(
                        f"Verification (V4) Failed: Professor '{prof_alias}' has a minimum annual teaching load "
                        f"requirement ({min_ATL} hrs) that exceeds the total contact hours of all sections "
                        f"they are eligible to teach ({total_ATL} hrs)."
                    )

                # (V5) Individual semester capability considering max imbalance
                # Verifies that for each active semester, the professor's minimum semester 
                # load (STL_min) minus their maximum allowed imbalance (DELTA_max) does not 
                # exceed the total hours of sections available to them in that specific semester.
                max_DELTA: int = self.DELTA_max_p[prof_id]
                for semester, section_ids in sections_by_semester.items():
                    if not self.A_pm.get((prof_id, semester), 0):
                        continue
                    total_STL = weighted_TL(section_ids, prof_id)
                    min_STL: int = self.STL_min_pm[prof_id, semester]
                    difference: int = min_STL - max_DELTA
                    if difference > total_STL:
                        errors.append(
                            f"Verification (V5) Failed: For professor '{prof_alias}' in semester {semester}, "
                            f"the required math bound ({difference} hrs, calculated as minimum semester "
                            f"teaching load [{min_STL} hrs] - maximum imbalance [{max_DELTA} hrs]) "
                            f"exceeds the total contact hours of sections available for them in this "
                            f"semester ({total_STL} hrs)."
                        )

            if errors:
                raise DataValidationError(errors)

