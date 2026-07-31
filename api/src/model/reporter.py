from typing import Any
import pandas as pd
from ortools.sat.python.cp_model import CpSolver

from src.model.model import TCCModel
from src.utils.exceptions import ModelStateError
from src.data.constants import Constants
from src.data import Data

class SolutionReporter:
    """
    Extracts and formats DataFrames and reports from a solved TCCModel.
    """

    def __init__(self, model: TCCModel) -> None:
        self.model: TCCModel = model

    def solution(self) -> dict[str, Any]:
        if not self.model.solved_successfully:
            raise ModelStateError("No valid solution available: solver did not complete successfully.")
        df: pd.DataFrame = self.get_assignments_df()
        return {"content": df.to_csv(index=False)}

    def reports(self) -> dict[str, Any]:
        if not self.model.solved_successfully:
            raise ModelStateError("No valid solution available: solver did not complete successfully.")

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
                if (class_id, prof_id) in self.model.x_cp and solver.value(self.model.x_cp[class_id, prof_id]) == 1:
                    results.append({
                        Constants.SOLUTION_SEM: semester,
                        Constants.SOLUTION_DISC: disc_alias,
                        Constants.SOLUTION_CLASS_NUM: class_num,
                        Constants.SOLUTION_PROF_ASSIGNED: data.id_to_prof[prof_id]
                    })

        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=[Constants.SOLUTION_SEM, Constants.SOLUTION_DISC, Constants.SOLUTION_CLASS_NUM])

    def get_execution_time_metrics_df(self) -> pd.DataFrame:
        report_data: dict[str, list[Any]] = {
            "Metric": [
                "Solver max time (global) [s]", "Max time obj 1 [s]", "Max time obj 2 [s]",
                "Max time obj 3 [s]", "Max time obj 4 [s]", "Solver total time (internal) [s]",
                "Total execution time [s]", "Execution time obj 1 [s]", "Execution time obj 2 [s]",
                "Execution time obj 3 [s]", "Execution time obj 4 [s]"
            ],
            "Value": [
                self.model.metrics.get("solver_max_time"), self.model.metrics.get("max_time_obj_1"),
                self.model.metrics.get("max_time_obj_2"), self.model.metrics.get("max_time_obj_3"),
                self.model.metrics.get("max_time_obj_4"), self.model.metrics.get("solver_total_time"),
                self.model.metrics.get("total_execution_time"), self.model.metrics.get("time_obj_1"),
                self.model.metrics.get("time_obj_2"), self.model.metrics.get("time_obj_3"),
                self.model.metrics.get("time_obj_4")
            ]
        }
        return pd.DataFrame(report_data)

    def get_global_result_metrics_df(self) -> pd.DataFrame:
        solver: CpSolver = self.model.solver
        try:
            max_weight: float | None = solver.value(self.model.W_max) / self.model.SCALE
            min_weight: float | None = solver.value(self.model.W_min) / self.model.SCALE
            max_discs: int | None = solver.value(self.model.N_max)
            min_discs: int | None = solver.value(self.model.N_min)
        except Exception:
            max_weight = min_weight = max_discs = min_discs = None

        report_data: dict[str, list[Any]] = {
            "Metric": [
                "Max weight (W_max)", "Min weight (W_min)", "Max disciplines (N_max)",
                "Min disciplines (N_min)", "Loosen Factor obj 1 [%]", "Loosen Factor obj 2 [%]",
                "Loosen Factor obj 3", "Result obj 1 (Global satisfaction)",
                "Result obj 2 (Satisfaction balance)", "Result obj 3 (Global fragmentation)",
                "Result obj 4 (Fragmentation balance)"
            ],
            "Value": [
                max_weight, min_weight, max_discs, min_discs,
                self.model.metrics.get("loosen_obj1"), self.model.metrics.get("loosen_obj2"),
                self.model.metrics.get("loosen_obj3"), self.model.metrics.get("result_obj_1"),
                self.model.metrics.get("result_obj_2"), self.model.metrics.get("result_obj_3"),
                self.model.metrics.get("result_obj_4")
            ]
        }
        return pd.DataFrame(report_data)

    def get_profs_results_df(self) -> pd.DataFrame:
        data: Data = self.model.data
        solver: CpSolver = self.model.solver
        results: list[dict[str, Any]] = []

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            total_ATL: int = data.ATL_min_p[prof_id] + data.TO_max_p[prof_id]
            
            assigned_STL_1: int = solver.value(self.model.STL_ps[prof_id, 1]) if (prof_id, 1) in self.model.STL_ps else 0
            assigned_STL_2: int = solver.value(self.model.STL_ps[prof_id, 2]) if (prof_id, 2) in self.model.STL_ps else 0
            assigned_total_ATL: int = solver.value(self.model.ATL_p[prof_id]) if prof_id in self.model.ATL_p else 0
            DELTA_p: int = solver.value(self.model.DELTA_p[prof_id]) if prof_id in self.model.DELTA_p else 0
            TO_p: int = solver.value(self.model.TO_p[prof_id]) if prof_id in self.model.TO_p else 0
            N_p: int = solver.value(self.model.N_p[prof_id]) if prof_id in self.model.N_p else 0
            W_p: float = (solver.value(self.model.W_p[prof_id]) / self.model.SCALE) if prof_id in self.model.W_p else 0.0

            results.append({
                "Professor": prof_alias, "Max Imbalance": data.DELTA_max_p[prof_id],
                "Min Semester 1 Teaching Load": data.STL_min_ps[prof_id, 1],
                "Min Semester 2 Teaching Load": data.STL_min_ps[prof_id, 2],
                "Max Annual Teaching Overload": data.TO_max_p[prof_id],
                "Total Annual Teaching Load": total_ATL,
                "Average Annual Teaching Load": round(total_ATL / 2.0, 2),
                "Imbalance (∆_p)": DELTA_p,
                "Assigned Semester 1 Teaching Load (STL_p1)": assigned_STL_1,
                "Assigned Semester 2 Teaching Load (STL_p2)": assigned_STL_2,
                "Teaching Overload (TO_p)": TO_p,
                "Assigned Total Annual Teaching Load (ATL_p)": assigned_total_ATL,
                "Assigned Average Annual Teaching Load": round(assigned_total_ATL / 2.0, 2),
                "Different disciplines (N_p)": N_p, "Weight (W_p)": round(W_p, 2)
            })
        return pd.DataFrame(results)

    def get_distribution_results_df(self) -> pd.DataFrame:
        data: Data = self.model.data
        solver: CpSolver = self.model.solver
        results: list[dict[str, Any]] = []

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            for class_id in data.classes.index:
                if (class_id, prof_id) in self.model.x_cp and solver.value(self.model.x_cp[class_id, prof_id]) == 1:
                    class_num, disc_id, semester = data.id_to_class[class_id]
                    pref: int | None = data.prof_pref.get((prof_id, class_id))
                    
                    results.append({
                        "Professor": prof_alias, "Semester": semester,
                        "Discipline": data.id_to_disc[disc_id], "Class Number": class_num,
                        "Discipline Contact Hours (H_d)": data.H_d[disc_id],
                        "Weight (W_cp)": data.W_cp[class_id, prof_id], "Preference": pref
                    })
        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Professor", "Semester", "Discipline", "Class Number"])
