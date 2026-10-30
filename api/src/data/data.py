"""Derivation of the model's indexes and parameters from the input sheets"""
from collections import defaultdict
from typing import Any, cast

import pandas as pd

from src.data.constants import Constants
from src.data.loader import IDataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


class Data:
    """Turns the validated CSVs into the indexes and parameters of the model.

    Everything downstream addresses professors, disciplines and classes by
    integer id; the CSV aliases only survive in the id<->alias maps built here.

    The public attributes are the model parameters, each named after the thesis
    and documented at its assignment in _build_params(): A_ps, STL_min_ps,
    ATL_min_p, TO_max_p, DELTA_max_p, DR_max_p, P_exc, P_atrib, P_otm, H_d,
    s_c, d_c, E_pd and W_cp.

    Attributes:
        discs, profs, classes, prefs, eligibility: The validated input frames
        semesters: Semester numbers the instance covers
        id_to_prof, prof_to_id, id_to_disc, disc_to_id, id_to_class,
            class_to_id: The alias <-> id maps
        preassigned: class id -> professor id, for classes fixed in advance
        prof_pref: (professor id, class id) -> stated preference
        PDS_disc_ids: Ids of the PDS disciplines, empty when there are none
        excluded_categories: The categories behind P_exc, normalized

    Raises:
        DataValidationError: The derived parameters fail V1-V5.
    """

    def __init__(self, loader: IDataLoader) -> None:
        self._loader: IDataLoader = loader

        self.discs: pd.DataFrame = self._loader.discs
        self.profs: pd.DataFrame = self._loader.profs
        self.classes: pd.DataFrame = self._loader.classes
        self.prefs: pd.DataFrame = self._loader.prefs
        self.eligibility: pd.DataFrame = self._loader.eligibility
        self.semesters: list[int] = self._loader.semesters

        self._build_indexes()
        self._build_params()
        self._run_logical_validation()

    def _build_indexes(self) -> None:
        """Builds the id<->alias maps and the preassignment/preference lookups.

        A class is keyed by the triple (class number, discipline id, semester).
        No defensive lookups here: DataValidator already checked that every
        referenced alias exists.
        """
        loader: IDataLoader = self._loader

        self.id_to_prof: dict[int, str] = {
            int(k): str(v) for k, v in loader.profs[Constants.PROF_ALIAS].to_dict().items()
        }
        self.id_to_disc: dict[int, str] = {
            int(k): str(v) for k, v in loader.discs[Constants.DISC_ALIAS].to_dict().items()
        }

        self.prof_to_id: dict[str, int] = {v: k for k, v in self.id_to_prof.items()}
        self.disc_to_id: dict[str, int] = {v: k for k, v in self.id_to_disc.items()}

        self.id_to_class: dict[int, tuple[int, int, int]] = {
            int(class_id): (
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

        # Empty when the instance offers no PDS discipline
        self.PDS_disc_ids: frozenset[int] = frozenset(
            self.disc_to_id[alias]
            for alias in Constants.PDS_DISC_ALIASES
            if alias in self.disc_to_id
        )

        self.preassigned: dict[int, int] = {
            int(class_id): self.prof_to_id[str(prof_alias)]
            for class_id, prof_alias in zip(
                loader.classes.index, 
                loader.classes[Constants.CLASS_PREASSIGNED]
            )
            if not pd.isna(prof_alias) 
            and str(prof_alias).strip() not in ("0", "0.0", "") 
            and str(prof_alias) in self.prof_to_id
        }

        self.prof_pref: dict[tuple[int, int], int] = {
            (
                self.prof_to_id[str(prof_name)],
                self.class_to_id[(int(class_num), self.disc_to_id[str(disc_alias)], int(semester))]
            ): int(pref)
            for prof_name, semester, disc_alias, class_num, pref in zip(
                loader.prefs[Constants.PREF_PROF],
                loader.prefs[Constants.PREF_SEM],
                loader.prefs[Constants.PREF_DISC],
                loader.prefs[Constants.PREF_CLASS_NUM],
                loader.prefs[Constants.PREF_VALUE]
            )
        }

        # CSV coordinates for the error targets. The alias column and the
        # header take line and column 1, so both axes start at 2.
        self._eligibility_rows: dict[str, int] = {
            str(alias): line
            for line, alias in enumerate(loader.eligibility.index, start=2)
        }
        self._eligibility_columns: dict[str, int] = {
            str(alias): column
            for column, alias in enumerate(loader.eligibility.columns, start=2)
        }

    def _build_params(self) -> None:
        """Derives the model parameters.

        The comments below use the thesis notation.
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

        # STL^(min)_ps – minimum semester teaching load of professor p in
        # semester s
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
        self.DELTA_max_p: dict[int, int] = (
            loader.profs[Constants.PROF_MAX_DELTA].astype(int).to_dict()
        )

        # DR^(max)_p ∈ N – maximum discipline repetition per year allowed for
        # professor p
        self.DR_max_p: dict[int, int] = (
            loader.profs[Constants.PROF_MAX_DR]
            .astype(int)
            .to_dict()
        )  

        # P^exc – professors whose category the run leaves out of the objectives
        self.excluded_categories: frozenset[str] = loader.excluded_categories
        self.P_exc: frozenset[int] = frozenset(
            int(cast(Any, prof_id))
            for prof_id, category in loader.profs[Constants.PROF_CATEGORY].items()
            if category in loader.excluded_categories
        )

        # P^atrib – professors sure to take a class: a minimum load forces one
        # by R3, a preassignment by R1. W_p divides by the class count, so only
        # they have one.
        self.P_atrib: frozenset[int] = frozenset(
            prof_id for prof_id, min_ATL in self.ATL_min_p.items() if min_ATL > 0
        ) | frozenset(self.preassigned.values())

        # P^otm – professors the four objectives range over
        self.P_otm: frozenset[int] = self.P_atrib - self.P_exc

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

        # class id -> (discipline alias, semester)
        class_metadata: dict[int, tuple[str, int]] = {
            class_id: (
                self.id_to_disc[self.id_to_class[class_id][1]],
                self.id_to_class[class_id][2]
            )
            for class_id in loader.classes.index
        }

        # discipline alias -> sibling classes, for rule 4 below. Either
        # semester: a preference for the discipline in one signals willingness
        # to teach it in the other.
        class_id_groups: dict[str, list] = defaultdict(list)
        for class_id in loader.classes.index:
            disc_name, _ = class_metadata[class_id]
            class_id_groups[disc_name].append(class_id)

        # First rule that applies decides the weight:
        #   1. p inactive that semester     -> 0 (hard gate)
        #   2. class preassigned            -> 10 to that p, 0 to the rest
        #   3. p stated a preference        -> that preference, at least 2
        #   4. p preferred a sibling class  -> 2 (already willing to teach it)
        #   5. otherwise                    -> E_pd (1 if eligible, else 0)
        # Weight 0 means "cannot be assigned": PDTFModel never creates x_cp for
        # such pairs, which is how R2 is enforced.
        for prof_id in loader.profs.index:
            for class_id in loader.classes.index:

                pref = self.prof_pref.get((prof_id, class_id), 0)
                disc_name, semester = class_metadata[class_id]

                if not self.A_ps.get((prof_id, semester), 0):
                    weight = Constants.WEIGHT_ZERO

                elif class_id in self.preassigned:
                    if self.preassigned[class_id] == prof_id:
                        weight = Constants.WEIGHT_PREASSIGNED
                    else:
                        weight = Constants.WEIGHT_ZERO

                elif pref > 0:
                    # Never worth less than the sibling-class nudge of rule 4
                    weight = max(pref, Constants.WEIGHT_MIN_PREF)

                else:
                    classes_ids = class_id_groups[disc_name]

                    prefer_other_class = any(
                        self.prof_pref.get((prof_id, _class_id), 0) > 0
                        for _class_id in classes_ids if _class_id != class_id
                    )

                    if prefer_other_class:
                        weight = Constants.WEIGHT_MIN_PREF
                    else:
                        disc_id = self.disc_to_id[disc_name]
                        weight = self.E_pd.get((prof_id, disc_id), 0)

                self.W_cp[(class_id, prof_id)] = weight

    @staticmethod
    def csv_line(row_index: Any) -> int:
        """Converts a frame row index to the CSV line the user sees.

        Args:
            row_index: Position of the row in its frame, counted from 0

        Returns:
            The CSV line number. The header holds line 1, hence +2.
        """
        return int(row_index) + 2

    def class_target(self, class_id: int) -> ErrorTarget:
        """Returns the Classes row a class was read from."""
        return ErrorTarget(sheet=Sheet.CLASSES, line=self.csv_line(class_id))

    def prof_target(self, prof_id: int) -> ErrorTarget:
        """Returns the Professors row a professor was read from."""
        return ErrorTarget(sheet=Sheet.PROFESSORS, line=self.csv_line(prof_id))

    def eligibility_target(self, prof_alias: str, disc_alias: str) -> ErrorTarget | None:
        """Returns the matrix cell, or None if either axis is missing."""
        line: int | None = self._eligibility_rows.get(prof_alias)
        column: int | None = self._eligibility_columns.get(disc_alias)
        if line is None or column is None:
            return None
        return ErrorTarget(
            sheet=Sheet.ELIGIBILITY,
            line=line,
            column=column,
            row_key=prof_alias,
            col_key=disc_alias,
        )

    def eligibility_column_target(self, disc_alias: str) -> ErrorTarget | None:
        """Returns a discipline's column, pointing at the header line."""
        column: int | None = self._eligibility_columns.get(disc_alias)
        if column is None:
            return None
        return ErrorTarget(
            sheet=Sheet.ELIGIBILITY, line=1, column=column, col_key=disc_alias
        )

    def _run_logical_validation(self) -> None:
        """Runs checks V1-V5 on the derived parameters.

        These catch provably unsolvable input before CP-SAT is built, so the
        user gets a specific message instead of a bare INFEASIBLE.

        Raises:
            DataValidationError: One or more checks failed. Carries every
                failure, not just the first.
        """

        loader: IDataLoader = self._loader
        problems: list[Problem] = []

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

        # Neither total is one row's fault, so both target the sheets to change.
        totals_targets: tuple[ErrorTarget, ...] = (
            ErrorTarget(sheet=Sheet.PROFESSORS), ErrorTarget(sheet=Sheet.CLASSES)
        )

        # (V1) total min ATL across all professors can't exceed total contact
        # hours offered.
        if total_min_ATL > total_disc_h:
            problems.append(Problem(
                code=Code.V1,
                problem=(
                    f"A carga horária mínima anual de todos os professores "
                    f"({total_min_ATL} h) excede a carga horária total das turmas "
                    f"({total_disc_h} h), de modo que a demanda é insuficiente."
                ),
                fix="Reduza as cargas horárias mínimas por semestre ou ofereça mais turmas.",
                targets=totals_targets,
            ))

        # (V2) total contact hours can't exceed total professor capacity
        # (min ATL + max TO).
        total_max_TO: int = sum(self.TO_max_p.values())
        abs_max_TL = total_min_ATL + total_max_TO
        if total_disc_h > abs_max_TL:
            problems.append(Problem(
                code=Code.V2,
                problem=(
                    f"A carga horária total das turmas ({total_disc_h} h) excede a "
                    f"capacidade máxima dos professores ({abs_max_TL} h, calculada como "
                    f"carga horária mínima anual total [{total_min_ATL} h] + carga horária "
                    f"excedente máxima total [{total_max_TO} h]), de modo que a demanda é "
                    f"excessiva."
                ),
                fix="Aumente a carga horária excedente máxima ou ofereça menos turmas.",
                targets=totals_targets,
            ))

        # (V3) every class needs a professor with W_cp > 0. A preassignment to a
        # professor inactive that semester fails it too, and gets its own
        # message: the generic one points at the eligibility matrix, where the
        # mistake is not.
        for class_id in loader.classes.index:
            if any(
                self.W_cp.get((class_id, _prof_id), 0) > Constants.WEIGHT_ZERO
                for _prof_id in loader.profs.index
            ):
                continue

            class_num, disc_id, class_semester = self.id_to_class[class_id]
            disc_alias: str = self.id_to_disc[disc_id]
            which: str = (
                f"A turma '{class_num}' da disciplina '{disc_alias}' no semestre "
                f"{class_semester}"
            )

            preassigned_id: int | None = self.preassigned.get(class_id)
            if (
                preassigned_id is not None
                and not self.A_ps.get((preassigned_id, class_semester), 0)
            ):
                problems.append(Problem(
                    code=Code.V3,
                    problem=(
                        f"{which} está pré-atribuída ao professor "
                        f"'{self.id_to_prof[preassigned_id]}', que está marcado como inativo "
                        f"no semestre {class_semester}, de modo que nenhum professor pode "
                        f"recebê-la."
                    ),
                    fix="Corrija a pré-atribuição ou a marcação de semestre ativo do professor.",
                    targets=(
                        self.class_target(class_id), self.prof_target(preassigned_id)
                    ),
                ))
            else:
                # The missing tick is somewhere in the discipline's column.
                column_target: ErrorTarget | None = self.eligibility_column_target(disc_alias)
                problems.append(Problem(
                    code=Code.V3,
                    problem=(
                        f"{which} não tem nenhum professor com peso de atribuição maior que "
                        f"zero, de modo que não pode ser atribuída."
                    ),
                    fix=(
                        f"Marque ao menos um professor ativo no semestre {class_semester} "
                        f"como elegível para '{disc_alias}'."
                    ),
                    targets=(
                        (self.class_target(class_id), column_target)
                        if column_target is not None
                        else (self.class_target(class_id),)
                    ),
                ))

        for prof_id in loader.profs.index:
            prof_alias = self.id_to_prof[prof_id]
            prof_target: ErrorTarget = self.prof_target(prof_id)

            # (V4) a minimum load in a semester the professor is inactive in
            # has no class to be met by. ATL_min_p still counts it, so left
            # alone it would be silently pushed onto the other semester.
            load_in_inactive_semester: bool = False
            for semester in self.semesters:
                min_STL_inactive: int = self.STL_min_ps[prof_id, semester]
                if min_STL_inactive > 0 and not self.A_ps.get((prof_id, semester), 0):
                    load_in_inactive_semester = True
                    problems.append(Problem(
                        code=Code.V4,
                        problem=(
                            f"O professor '{prof_alias}' tem carga horária mínima de "
                            f"{min_STL_inactive} h no semestre {semester}, em que está "
                            f"marcado como inativo."
                        ),
                        fix=(
                            f"Zere a carga horária mínima do semestre {semester} ou marque "
                            f"o professor como ativo nele."
                        ),
                        targets=(prof_target,),
                    ))

            # (V4) each professor's eligible classes (W_cp > 0) must cover
            # their own ATL_min. ATL_min_p still counts the inactive semester,
            # so this would restate the problem above.
            total_possible_ATL = weighted_H(list(loader.classes.index), prof_id)
            min_ATL: int = self.ATL_min_p[prof_id]
            if min_ATL > total_possible_ATL and not load_in_inactive_semester:
                problems.append(Problem(
                    code=Code.V4,
                    problem=(
                        f"O professor '{prof_alias}' tem carga horária mínima anual "
                        f"({min_ATL} h) que excede a carga horária total das turmas para as "
                        f"quais é elegível ({total_possible_ATL} h)."
                    ),
                    fix=(
                        "Reduza as cargas horárias mínimas por semestre do professor ou "
                        "amplie sua elegibilidade."
                    ),
                    targets=(prof_target,),
                ))

            # (V5) per active semester, STL_min - DELTA_max can't exceed the
            # hours available.
            max_DELTA: int = self.DELTA_max_p[prof_id]
            for semester, class_ids in classes_by_semester.items():
                if not self.A_ps.get((prof_id, semester), 0):
                    continue

                total_possible_STL = weighted_H(class_ids, prof_id)
                min_STL: int = self.STL_min_ps[prof_id, semester]
                difference: int = min_STL - max_DELTA
                if difference > total_possible_STL:
                    problems.append(Problem(
                        code=Code.V5,
                        problem=(
                            f"Para o professor '{prof_alias}' no semestre {semester}, o "
                            f"limite exigido ({difference} h, calculado como carga horária "
                            f"mínima do semestre [{min_STL} h] - desbalanceamento máximo "
                            f"[{max_DELTA} h]) excede a carga horária das turmas "
                            f"disponíveis a ele naquele semestre ({total_possible_STL} h)."
                        ),
                        fix=(
                            f"Reduza a carga horária mínima do professor no semestre "
                            f"{semester} ou aumente seu desbalanceamento máximo."
                        ),
                        targets=(prof_target,),
                    ))

        if problems:
            raise DataValidationError(problems)

