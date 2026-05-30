from src.data import Data
from ortools.sat.python import cp_model
from pathlib import Path

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data/raw"

def main():
    print("This is my TCC!")
    data: Data = Data(DATA_DIR)
    model: cp_model.CpModel = cp_model.CpModel()

    # === Structural Variables ===

    # xtp ∈ {0, 1} ∀t ∈ T, p ∈ P with: xtp = 1 if class t is assigned to professor p
    x = {}
    for t in data.classes.index:
        for p in data.professors.index:
            x[t, p] = model.new_bool_var(f"x[{t}, {p}]")

    # === Derived Variables ===

    # CHps ∈ Z≥0 ∀p ∈ P, s ∈ S 
    CH = {}
    # CHp ∈ Z≥0 ∀p ∈ P 
    CHa = {}
    for p in data.professors.index:
        max_annual_workload: int = 0

        for s in data.semester_to_id.values():
            max_semester_workload = sum(
                data.discipline_workload[data.classes_disciplines[t]]
                for t in data.classes.index
                if data.classes_semesters[t] == s
            )
            max_annual_workload += max_semester_workload

            CH[p, s] = model.new_int_var(0, max_semester_workload, f"CH_{p}_{s}")
            model.add(
                CH[p, s] == sum(
                    data.discipline_workload[data.classes_disciplines[t]] * x[t, p]
                    for t in data.classes.index
                    if data.classes_semesters[t] == s
                )
            )

        CHa[p] = model.new_int_var(0, max_annual_workload, f"CHa_{p}")
        model.add(
            CHa[p] == sum(
                CH[p, s]
                for s in data.semester_to_id.values()
            )
        )

if __name__ == "__main__":
    main()
