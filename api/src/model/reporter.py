from typing import Any

import pandas as pd
from ortools.sat.python.cp_model import CpSolver

from src.data import Data
from src.data.constants import Constants
from src.model.model import TCCModel
from src.utils.exceptions import ModelStateError


class SolutionReporter:
    """
    Turns a solved TCCModel into the CSV tables the API and the CLI hand back: the
    assignment itself plus the timing, global, per-professor and per-class reports.
    """

    def __init__(self, model: TCCModel) -> None:
        self.model: TCCModel = model
        self._weight_bounds: tuple[float, float] | None = None

    def solution(self) -> dict[str, Any]:
        if not self.model.solved_successfully:
            raise ModelStateError(
                "No valid solution available: solver did not complete successfully."
            )
        df: pd.DataFrame = self.get_assignments_df()
        return {"content": df.to_csv(index=False)}

    def reports(self) -> dict[str, Any]:
        if not self.model.solved_successfully:
            raise ModelStateError(
                "No valid solution available: solver did not complete successfully."
            )

        return {
            "execution_time_results": self.get_execution_time_metrics_df().to_csv(index=False),
            "global_results": self.get_global_result_metrics_df().to_csv(index=False),
            "professors_results": self.get_profs_results_df().to_csv(index=False),
            "distribution_results": self.get_distribution_results_df().to_csv(index=False)
        }

    def get_assignments_df(self) -> pd.DataFrame:
        data: Data = self.model.data
        solver: CpSolver = self.model.solver
        results: list[dict[str, Any]] = []

        for class_id in data.classes.index:
            class_num, disc_id, semester = data.id_to_class[class_id]
            disc_alias: str = data.id_to_disc[disc_id]

            for prof_id in data.profs.index:
                is_assigned = (
                    (class_id, prof_id) in self.model.x_cp
                    and solver.value(self.model.x_cp[class_id, prof_id]) == 1
                )
                if is_assigned:
                    results.append({
                        Constants.SOLUTION_SEM: semester,
                        Constants.SOLUTION_DISC: disc_alias,
                        Constants.SOLUTION_CLASS_NUM: class_num,
                        Constants.SOLUTION_PROF_ASSIGNED: data.id_to_prof[prof_id]
                    })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(
            by=[Constants.SOLUTION_SEM, Constants.SOLUTION_DISC, Constants.SOLUTION_CLASS_NUM]
        )

    def get_execution_time_metrics_df(self) -> pd.DataFrame:
        report_data: dict[str, list[Any]] = {
            "Metric": [
                "Solver max time (global) [s]", "Max time obj 1 [s]", "Max time obj 2 [s]",
                "Max time obj 3 [s]", "Max time obj 4 [s]", "Solver total time (internal) [s]",
                "Total execution time [s]", "Execution time obj 1 [s]", "Execution time obj 2 [s]",
                "Execution time obj 3 [s]", "Execution time obj 4 [s]"
            ],
            "Value": [
                self.model.metrics.get("solver_max_time"),
                self.model.metrics.get("max_time_obj_1"),
                self.model.metrics.get("max_time_obj_2"),
                self.model.metrics.get("max_time_obj_3"),
                self.model.metrics.get("max_time_obj_4"),
                self.model.metrics.get("solver_total_time"),
                self.model.metrics.get("total_execution_time"),
                self.model.metrics.get("time_obj_1"),
                self.model.metrics.get("time_obj_2"),
                self.model.metrics.get("time_obj_3"),
                self.model.metrics.get("time_obj_4")
            ]
        }
        return pd.DataFrame(report_data)

    def get_global_result_metrics_df(self) -> pd.DataFrame:
        solver: CpSolver = self.model.solver
        # The bound variables are missing on instances with no valid professors, and reading
        # them then raises. The report still carries the objective values, so blank them out.
        try:
            max_weight: float | None = solver.value(self.model.W_max) / self.model.SCALE
            min_weight: float | None = solver.value(self.model.W_min) / self.model.SCALE
            max_discs: int | None = solver.value(self.model.N_max)
            min_discs: int | None = solver.value(self.model.N_min)

        except Exception:
            max_weight = min_weight = max_discs = min_discs = None

        metrics = self.model.metrics
        labels: dict[str, str] = {
            "1": "Global satisfaction", "2": "Satisfaction balance",
            "3": "Global fragmentation", "4": "Fragmentation balance"
        }

        names: list[str] = [
            "Max weight (W_max)", "Min weight (W_min)", "Max disciplines (N_max)",
            "Min disciplines (N_min)", "Loosen Factor obj 1 [%]", "Loosen Factor obj 2 [%]",
            "Loosen Factor obj 3", "Status (overall)"
        ]
        values: list[Any] = [
            f"{max_weight:g}" if max_weight is not None else None,
            f"{min_weight:g}" if min_weight is not None else None,
            str(max_discs) if max_discs is not None else None,
            str(min_discs) if min_discs is not None else None,
            metrics.get("loosen_obj1"), metrics.get("loosen_obj2"),
            metrics.get("loosen_obj3"), metrics.get("final_status")
        ]

        for key, label in labels.items():
            names.append(f"Status obj {key} ({label})")
            values.append(metrics.get(f"status_obj_{key}"))

        # Optimum value vs final value: the gap between them is what the loosen factors
        # bought, so both are reported side by side.
        for key, label in labels.items():
            names.append(f"Optimum value obj {key} ({label})")
            values.append(metrics.get(f"stage_result_obj_{key}"))

        for key, label in labels.items():
            names.append(f"Final value obj {key} ({label})")
            values.append(metrics.get(f"result_obj_{key}"))

        return pd.DataFrame({"Metric": names, "Value": values})

    def get_profs_results_df(self) -> pd.DataFrame:
        data: Data = self.model.data
        solver: CpSolver = self.model.solver
        results: list[dict[str, Any]] = []

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            total_ATL: int = data.ATL_min_p[prof_id]
            
            m: TCCModel = self.model
            in_STL_1 = (prof_id, 1) in m.STL_ps
            in_STL_2 = (prof_id, 2) in m.STL_ps
            assigned_STL_1: int = solver.value(m.STL_ps[prof_id, 1]) if in_STL_1 else 0
            assigned_STL_2: int = solver.value(m.STL_ps[prof_id, 2]) if in_STL_2 else 0
            assigned_total_ATL: int = solver.value(m.ATL_p[prof_id]) if prof_id in m.ATL_p else 0
            DELTA_p: int = solver.value(m.DELTA_p[prof_id]) if prof_id in m.DELTA_p else 0
            TO_p: int = solver.value(m.TO_p[prof_id]) if prof_id in m.TO_p else 0
            N_p: int = solver.value(m.N_p[prof_id]) if prof_id in m.N_p else 0
            # W_p only exists for professors kept in the satisfaction objectives.
            W_p: float = (
                solver.value(m.W_p[prof_id]) / m.SCALE if prof_id in m.valid_profs else 0.0
            )

            results.append({
                "Professor": prof_alias, 
                "Max Imbalance": data.DELTA_max_p[prof_id],
                "Min Semester 1 Teaching Load": data.STL_min_ps[prof_id, 1],
                "Min Semester 2 Teaching Load": data.STL_min_ps[prof_id, 2],
                "Max Annual Teaching Overload": data.TO_max_p[prof_id],
                # Annual loads divided by 2 to read as a per-semester average.
                "Average Teaching Load": round(total_ATL / 2.0, 2),
                "Assigned Semester 1 Teaching Load (STL_p1)": assigned_STL_1,
                "Assigned Semester 2 Teaching Load (STL_p2)": assigned_STL_2,
                "Teaching Overload (TO_p)": TO_p,
                "Assigned Average Teaching Load": round(assigned_total_ATL / 2.0, 2),
                "Imbalance (∆_p)": DELTA_p,
                "Different disciplines (N_p)": N_p, 
                "Weight (W_p)": W_p
            })
        return pd.DataFrame(results)

    def get_distribution_results_df(self) -> pd.DataFrame:
        data: Data = self.model.data
        solver: CpSolver = self.model.solver
        results: list[dict[str, Any]] = []

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            for class_id in data.classes.index:
                is_assigned = (
                    (class_id, prof_id) in self.model.x_cp
                    and solver.value(self.model.x_cp[class_id, prof_id]) == 1
                )
                if is_assigned:
                    class_num, disc_id, semester = data.id_to_class[class_id]
                    pref: int | None = data.prof_pref.get((prof_id, class_id))
                    
                    results.append({
                        "Professor": prof_alias, 
                        "Semester": semester,
                        "Discipline": data.id_to_disc[disc_id], 
                        "Class Number": class_num,
                        "Discipline Contact Hours (H_d)": data.H_d[disc_id],
                        "Weight (W_cp)": data.W_cp[class_id, prof_id], 
                        "Preference": str(int(pref)) if pref is not None else None,
                    })
        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Professor", "Semester", "Discipline", "Class Number"])

    # Currently unused: kept for reports that need W_p on a fixed 1-10 scale.
    def normalize_weight(self, weight: float | None) -> float | None:
        """Rescales a weight linearly so W_min maps to 1 and W_max to 10, None if unset."""

        if weight is None or weight == 0:
            return None

        if self._weight_bounds is None:
            self._weight_bounds = (
                self.model.solver.value(self.model.W_min) / self.model.SCALE,
                self.model.solver.value(self.model.W_max) / self.model.SCALE,
            )

        min_weight, max_weight = self._weight_bounds

        if max_weight == min_weight:
            return 10.0

        normalized = 1 + (weight - min_weight) * 9 / (max_weight - min_weight)
        return round(normalized, 2)
