import pandas as pd

from src.data import Data
from src.data.constants import Constants


def parse_solution_row(data: Data, row: pd.Series) -> tuple[int, int]:
    """
    Parses one row of an externally supplied solution CSV into a (class_id, prof_id) pair.
    Shared by SolutionChecker and SolutionEvaluator so both reject malformed rows the same way.
    Columns are read by position (see Constants.SOLUTION_*_IDX), not by header text, so a
    typo'd/reworded header in the source file doesn't break parsing.
    Raises IndexError for a row with too few columns, KeyError for unrecognized aliases,
    ValueError for non-numeric Turma/Semestre.
    """
    prof_id: int = data.prof_to_id[str(row.iloc[Constants.SOLUTION_PROF_ASSIGNED_IDX]).strip()]
    disc_id: int = data.disc_to_id[str(row.iloc[Constants.SOLUTION_DISC_IDX]).strip()]
    # float() first so pandas' float-casting of int columns (e.g. "1.0" from an
    # NaN-containing column) parses the same as a plain "1".
    class_num: int = int(float(str(row.iloc[Constants.SOLUTION_CLASS_NUM_IDX]).strip()))
    semester: int = int(float(str(row.iloc[Constants.SOLUTION_SEM_IDX]).strip()))
    class_id: int = data.class_to_id[(class_num, disc_id, semester)]
    return class_id, prof_id

class SolutionChecker:
    """
    Checks a solution (class -> professor assignment) against constraints
    R1-R10 of TCCModel, without invoking CP-SAT. Since the solution is
    already a fixed assignment, every constraint can be recomputed directly
    from the data -- this allows reporting ALL violations at once, with
    detail on which constraint was broken and by how much.
    """

    def __init__(self, data: Data) -> None:
        self._data: Data = data

    def check(self, solution: pd.DataFrame) -> list[str]:
        data: Data = self._data
        errors: list[str] = []
        assignment: dict[int, int] = {}  # class_id -> prof_id

        for idx, row in solution.iterrows():
            try:
                class_id, prof_id = parse_solution_row(data, row)
            except (KeyError, ValueError, IndexError) as e:
                errors.append(f"Row {idx}: unrecognized reference in the solution ({e}).")
                continue

            if class_id in assignment:
                class_num, disc_id, semester = data.id_to_class[class_id]
                errors.append(
                    f"Row {idx}: class '{class_num}' ({data.id_to_disc[disc_id]}, "
                    f"semester {semester}) appears more than once in the solution."
                )
                continue

            assignment[class_id] = prof_id

        # R1: every class must be assigned to exactly one professor
        for class_id in data.classes.index:
            if class_id not in assignment:
                class_num, disc_id, semester = data.id_to_class[class_id]
                errors.append(
                    f"[R1 ] Class '{class_num}' ({data.id_to_disc[disc_id]}, semester "
                    f"{semester}) was not assigned to any professor."
                )

        # R2: professor must be eligible (W_cp > 0) for the class
        for class_id, prof_id in assignment.items():
            if data.W_cp.get((class_id, prof_id), 0) <= Constants.WEIGHT_ZERO:
                class_num, disc_id, semester = data.id_to_class[class_id]
                errors.append(
                    f"[R2 ] Professor '{data.id_to_prof[prof_id]}' is not eligible for "
                    f"class '{class_num}' ({data.id_to_disc[disc_id]}, semester {semester})."
                )

        # Preassignment defined in the Classes sheet
        for class_id in data.classes.index:
            preassigned = data.classes.loc[class_id, Constants.CLASS_PREASSIGNED]
            if pd.isna(preassigned) or str(preassigned).strip() in ("0", "0.0", ""):
                continue

            expected_prof_id = data.prof_to_id.get(str(preassigned).strip())
            actual_prof_id = assignment.get(class_id)
            if expected_prof_id is not None and actual_prof_id != expected_prof_id:
                class_num, disc_id, semester = data.id_to_class[class_id]
                got = data.id_to_prof[actual_prof_id] if actual_prof_id is not None else "NONE"
                errors.append(
                    f"[Preassignment] Class '{class_num}' ({data.id_to_disc[disc_id]}, "
                    f"semester {semester}) should belong to professor '{preassigned}', but "
                    f"was assigned to '{got}'."
                )

        classes_by_prof: dict[int, list[int]] = {}
        for class_id, prof_id in assignment.items():
            classes_by_prof.setdefault(prof_id, []).append(class_id)

        PDS1_id: int = data.disc_to_id["PDS1"]
        PDS2_id: int = data.disc_to_id["PDS2"]

        for prof_id in data.profs.index:
            prof_classes: list[int] = classes_by_prof.get(prof_id, [])
            prof_name: str = data.id_to_prof[prof_id]

            STL_ps: dict[int, int] = {s: 0 for s in data.semesters}
            for class_id in prof_classes:
                STL_ps[data.s_c[class_id]] += data.H_d[data.d_c[class_id]]
            ATL_p: int = sum(STL_ps.values())

            if ATL_p < data.ATL_min_p[prof_id]:
                errors.append(
                    f"[R3 ] Professor '{prof_name}': ATL={ATL_p} below the minimum "
                    f"({data.ATL_min_p[prof_id]})."
                )

            TO_p: int = ATL_p - data.ATL_min_p[prof_id]
            if TO_p > data.TO_max_p[prof_id]:
                errors.append(
                    f"[R4 ] Professor '{prof_name}': overload TO={TO_p} above the limit "
                    f"({data.TO_max_p[prof_id]})."
                )

            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                DELTA_p: int = abs(STL_ps[1] - STL_ps[2])
                if DELTA_p > data.DELTA_max_p[prof_id]:
                    errors.append(
                        f"[R5 ] Professor '{prof_name}': imbalance ∆={DELTA_p} above the limit "
                        f"({data.DELTA_max_p[prof_id]})."
                    )

            for semester in data.semesters:
                pds_count: int = sum(
                    1 for class_id in prof_classes
                    if data.s_c[class_id] == semester and data.d_c[class_id] in (PDS1_id, PDS2_id)
                )
                if pds_count > data.PDS_max_def:
                    errors.append(
                        f"[R9 ] Professor '{prof_name}', semester {semester}: {pds_count} "
                        f"PDS1/PDS2 classes above the limit ({data.PDS_max_def})."
                    )

            disc_counts: dict[int, int] = {}
            for class_id in prof_classes:
                disc_id = data.d_c[class_id]
                if disc_id in (PDS1_id, PDS2_id):
                    continue
                disc_counts[disc_id] = disc_counts.get(disc_id, 0) + 1

            for disc_id, count in disc_counts.items():
                if count > data.DR_max_p[prof_id]:
                    errors.append(
                        f"[R10] Professor '{prof_name}': {count} classes of "
                        f"'{data.id_to_disc[disc_id]}' above the limit ({data.DR_max_p[prof_id]})."
                    )

        return errors
