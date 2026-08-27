"""Rule-by-rule audit of an assignment produced outside the solver."""
import pandas as pd

from src.data import Data
from src.data.constants import Constants
from src.utils.problems import Code, ErrorTarget, Problem


def parse_solution_row(data: Data, row: pd.Series) -> tuple[int, int]:
    """Reads one row of a solution CSV as a (class_id, prof_id) pair.

    Columns are taken by position (Constants.SOLUTION_*_IDX), never by header
    text. Shared by SolutionChecker and SolutionEvaluator so both reject the
    same rows.

    Args:
        data: The instance the aliases are resolved against.
        row: One row of the uploaded solution.

    Returns:
        The class and professor ids the row names.

    Raises:
        IndexError: The row has fewer columns than the layout expects.
        KeyError: An alias or class triple is not part of the instance.
        ValueError: Turma or Semestre does not read as a number.
    """
    prof_id: int = data.prof_to_id[str(row.iloc[Constants.SOLUTION_PROF_ASSIGNED_IDX]).strip()]
    disc_id: int = data.disc_to_id[str(row.iloc[Constants.SOLUTION_DISC_IDX]).strip()]
    # via float(): pandas turns an int column with blanks into floats, so the same class
    # number arrives as "1" or "1.0"
    class_num: int = int(float(str(row.iloc[Constants.SOLUTION_CLASS_NUM_IDX]).strip()))
    semester: int = int(float(str(row.iloc[Constants.SOLUTION_SEM_IDX]).strip()))
    class_id: int = data.class_to_id[(class_num, disc_id, semester)]
    return class_id, prof_id

class SolutionChecker:
    """Checks a finished assignment against R1-R10 without CP-SAT.

    The assignment is fixed, so each rule is recomputed arithmetically. That is
    what lets the report list every violation at once, with its value, instead
    of one "INFEASIBLE".

    R6-R8 are absent on purpose: R6 only defines y_pd, and R7/R8 tie W_p and
    N_p to W_min and N_max, which exist only while the objectives are being
    optimized.
    """

    def __init__(self, data: Data) -> None:
        self._data: Data = data

    def check(self, solution: pd.DataFrame) -> list[Problem]:
        """Audits an assignment.

        Args:
            solution: The assignment to check, one class per row.

        Returns:
            Every violation found, in rule order. Empty when the assignment is
            legal. Unreadable rows are reported and skipped, so a broken row
            does not stop the remaining checks.
        """
        data: Data = self._data
        problems: list[Problem] = []
        assignment: dict[int, int] = {}  # class_id -> prof_id

        for idx, row in solution.iterrows():
            try:
                class_id, prof_id = parse_solution_row(data, row)
            except (KeyError, ValueError, IndexError) as e:
                problems.append(Problem(
                    code=Code.A1,
                    problem=f"Row {idx} of the solution holds a reference that does not "
                            f"resolve ({e}).",
                ))
                continue

            if class_id in assignment:
                class_num, disc_id, semester = data.id_to_class[class_id]
                problems.append(Problem(
                    code=Code.A2,
                    problem=f"Class '{class_num}' ({data.id_to_disc[disc_id]}, semester "
                            f"{semester}) appears more than once in the solution; the repeat "
                            f"is at row {idx}.",
                    targets=(data.class_target(class_id),),
                ))
                continue

            assignment[class_id] = prof_id

        # (R1) every class assigned exactly once; duplicates were already caught above
        for class_id in data.classes.index:
            if class_id not in assignment:
                class_num, disc_id, semester = data.id_to_class[class_id]
                problems.append(Problem(
                    code=Code.R1,
                    problem=f"Class '{class_num}' ({data.id_to_disc[disc_id]}, semester "
                            f"{semester}) was not assigned to any professor.",
                    targets=(data.class_target(class_id),),
                ))

        # (R2) the pair must carry a positive weight
        for class_id, prof_id in assignment.items():
            if data.W_cp.get((class_id, prof_id), 0) <= Constants.WEIGHT_ZERO:
                class_num, disc_id, semester = data.id_to_class[class_id]
                prof_alias: str = data.id_to_prof[prof_id]
                disc_alias: str = data.id_to_disc[disc_id]
                cell: ErrorTarget | None = data.eligibility_target(prof_alias, disc_alias)
                problems.append(Problem(
                    code=Code.R2,
                    problem=f"Professor '{prof_alias}' is not eligible for class "
                            f"'{class_num}' ({disc_alias}, semester {semester}).",
                    targets=(
                        (data.class_target(class_id), cell)
                        if cell is not None
                        else (data.class_target(class_id),)
                    ),
                ))

        # Preassignments reach the model only through W_cp, so an outside solution has to be
        # checked against the Classes sheet directly
        for class_id in data.classes.index:
            preassigned = data.classes.loc[class_id, Constants.CLASS_PREASSIGNED]
            if pd.isna(preassigned) or str(preassigned).strip() in ("0", "0.0", ""):
                continue

            expected_prof_id = data.prof_to_id.get(str(preassigned).strip())
            actual_prof_id = assignment.get(class_id)
            if expected_prof_id is not None and actual_prof_id != expected_prof_id:
                class_num, disc_id, semester = data.id_to_class[class_id]
                got = data.id_to_prof[actual_prof_id] if actual_prof_id is not None else "NONE"
                problems.append(Problem(
                    code=Code.PRE,
                    problem=f"Class '{class_num}' ({data.id_to_disc[disc_id]}, semester "
                            f"{semester}) should belong to professor '{preassigned}', but was "
                            f"assigned to '{got}'.",
                    targets=(data.class_target(class_id),),
                ))

        classes_by_prof: dict[int, list[int]] = {}
        for class_id, prof_id in assignment.items():
            classes_by_prof.setdefault(prof_id, []).append(class_id)

        PDS_ids: frozenset[int] = data.PDS_disc_ids

        for prof_id in data.profs.index:
            prof_classes: list[int] = classes_by_prof.get(prof_id, [])
            prof_name: str = data.id_to_prof[prof_id]

            STL_ps: dict[int, int] = {s: 0 for s in data.semesters}
            for class_id in prof_classes:
                STL_ps[data.s_c[class_id]] += data.H_d[data.d_c[class_id]]
            ATL_p: int = sum(STL_ps.values())

            if ATL_p < data.ATL_min_p[prof_id]:
                problems.append(Problem(
                    code=Code.R3,
                    problem=f"Professor '{prof_name}': ATL={ATL_p}, below the minimum of "
                            f"{data.ATL_min_p[prof_id]}.",
                    targets=(data.prof_target(prof_id),),
                ))

            TO_p: int = ATL_p - data.ATL_min_p[prof_id]
            if TO_p > data.TO_max_p[prof_id]:
                problems.append(Problem(
                    code=Code.R4,
                    problem=f"Professor '{prof_name}': overload TO={TO_p}, above the limit of "
                            f"{data.TO_max_p[prof_id]}.",
                    targets=(data.prof_target(prof_id),),
                ))

            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                DELTA_p: int = abs(STL_ps[1] - STL_ps[2])
                if DELTA_p > data.DELTA_max_p[prof_id]:
                    problems.append(Problem(
                        code=Code.R5,
                        problem=f"Professor '{prof_name}': imbalance ∆={DELTA_p}, above the "
                                f"limit of {data.DELTA_max_p[prof_id]}.",
                        targets=(data.prof_target(prof_id),),
                    ))

            for semester in data.semesters:
                pds_count: int = sum(
                    1 for class_id in prof_classes
                    if data.s_c[class_id] == semester and data.d_c[class_id] in PDS_ids
                )
                if pds_count > data.PDS_max_def:
                    pds_names = "/".join(Constants.PDS_DISC_ALIASES)
                    problems.append(Problem(
                        code=Code.R9,
                        problem=f"Professor '{prof_name}', semester {semester}: {pds_count} "
                                f"{pds_names} classes, above the limit of "
                                f"{data.PDS_max_def}.",
                        targets=(data.prof_target(prof_id),),
                    ))

            disc_counts: dict[int, int] = {}
            for class_id in prof_classes:
                disc_id = data.d_c[class_id]
                if disc_id in PDS_ids:
                    continue
                disc_counts[disc_id] = disc_counts.get(disc_id, 0) + 1

            for disc_id, count in disc_counts.items():
                if count > data.DR_max_p[prof_id]:
                    problems.append(Problem(
                        code=Code.R10,
                        problem=f"Professor '{prof_name}': {count} classes of "
                                f"'{data.id_to_disc[disc_id]}', above the limit of "
                                f"{data.DR_max_p[prof_id]}.",
                        targets=(data.prof_target(prof_id),),
                    ))

        return problems
