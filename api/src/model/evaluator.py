"""Avalia soluções externas nos mesmos objetivos do otimizador."""
import time
from typing import Any

import pandas as pd
from ortools.sat.python.cp_model import FEASIBLE, OPTIMAL, CpSolverStatus

from src.data import Data
from src.model.checker import SolutionChecker, parse_solution_row, unresolved_row_problem
from src.model.model import PDTFModel, format_objective
from src.model.reporter import PDS_COLUMN, PREASSIGNED_DISCS_COLUMN, SolutionReporter
from src.utils.exceptions import DataValidationError, ModelInfeasibleError, PDTFModelError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem


def failure_reason(exc: PDTFModelError) -> str:
    """Motivo da falha: o primeiro problema e quantos mais houver.

    A user_message de um DataValidationError já é a lista inteira dos
    problemas, então fica de fora.
    """
    if not exc.problems:
        return exc.user_message
    problem: Problem = exc.problems[0]
    first: str = " ".join(part for part in (problem.problem, problem.where, problem.fix) if part)
    if not isinstance(exc, DataValidationError):
        first = f"{exc.user_message} {first}"
    rest: int = len(exc.problems) - 1
    if rest == 0:
        return first
    return f"{first} E mais {rest} problema(s)."


class SolutionEvaluator:
    """Avalia uma solução externa nos quatro objetivos do otimizador.

    Todo x_cp é fixado na atribuição dada, então os valores são comparáveis
    com os de uma solução gerada.
    """

    MAX_COMPARED_SOLUTIONS: int = 4

    def __init__(self, data: Data, logger: ExecutionLogger) -> None:
        self.data: Data = data
        self.logger: ExecutionLogger = logger
        self.last_eval_model: PDTFModel | None = None

    def evaluate_solution(self, solution: pd.DataFrame) -> dict[str, Any]:
        """Confere R1-R7, fixa todo x_cp e resolve o modelo.

        Os objetivos saem das próprias expressões do modelo, não de um cálculo
        paralelo que poderia divergir dele.

        Returns:
            Métricas no mesmo formato das de um solve.

        Raises:
            ModelInfeasibleError: A solução viola uma regra rígida ou o modelo
                a rejeita.
            DataValidationError: Uma linha é ilegível, cita algo que não
                existe na instância ou repete uma turma (A1/A2), ou nenhum
                professor entra nos objetivos.
        """
        start_time = time.perf_counter()
        self.logger.header("Evaluating External Solution")

        eval_model = PDTFModel(self.data, self.logger)
        eval_model.build()

        violations: list[Problem] = SolutionChecker(self.data).check(solution)
        if any(problem.code in (Code.A1, Code.A2) for problem in violations):
            raise DataValidationError(violations)
        if violations:
            raise ModelInfeasibleError(
                f"The submitted solution violates {len(violations)} hard constraint(s).",
                problems=violations,
                user_message=(
                    f"A solução enviada viola {len(violations)} restrição(ões) rígida(s)."
                ),
            )

        # O checker já barra linhas irreconhecíveis (A1); se uma passar, ainda
        # é reportada como erro do arquivo, que é o que o usuário pode corrigir.
        active_assignments: set[tuple[int, int]] = set()
        for idx, row in solution.iterrows():
            try:
                class_id, prof_id = parse_solution_row(self.data, row)
                active_assignments.add((class_id, prof_id))
            except (KeyError, ValueError, IndexError) as exc:
                raise DataValidationError([unresolved_row_problem(idx, exc)]) from exc

        return self._score(eval_model, active_assignments, start_time)

    def evaluate_assignment(self, assignment: list[tuple[int, int]]) -> dict[str, Any]:
        """Avalia uma atribuição que o próprio otimizador encontrou.

        Pula a verificação R1–R7: a atribuição precisa vir do otimizador.

        Args:
            assignment: Pares (id da turma, id do professor).

        Returns:
            Métricas no mesmo formato das de um solve.

        Raises:
            ModelInfeasibleError: O modelo rejeita a atribuição.
            DataValidationError: Nenhum professor entra nos objetivos.
        """
        start_time = time.perf_counter()
        self.logger.header("Evaluating Best Solution So Far")
        eval_model = PDTFModel(self.data, self.logger)
        eval_model.build()
        return self._score(eval_model, set(assignment), start_time)

    def _score(
        self,
        eval_model: PDTFModel,
        active_assignments: set[tuple[int, int]],
        start_time: float,
    ) -> dict[str, Any]:
        """Fixa todo x_cp na atribuição e lê os quatro objetivos."""
        for (class_id, prof_id), var in eval_model.x_cp.items():
            if (class_id, prof_id) in active_assignments:
                eval_model.model.add(var == 1)
            else:
                eval_model.model.add(var == 0)

        self.logger.log("Propagating constraints and calculating objective values...")
        status: CpSolverStatus = eval_model.solver.solve(eval_model.model)
        final_status: str = eval_model.solver.status_name(status)

        if status not in (OPTIMAL, FEASIBLE):
            msg = (
                f"Evaluation failed with status {final_status}: the solution "
                "violates constraints."
            )
            self.logger.log(msg, level="ERROR")
            # O checker não achou nada, então não há regra certa a culpar.
            raise ModelInfeasibleError(msg, user_message=(
                "A solução passou em todas as verificações, mas o otimizador não conseguiu "
                "avaliá-la. Isso é um erro do Atridis, não do arquivo: guarde a solução e as "
                "planilhas de entrada e informe o problema."
            ))

        eval_model.solved_successfully = True
        solver = eval_model.solver

        professor_count: int = len(eval_model.P_otm)
        obj1_val: float = sum(
            solver.value(eval_model.W_p[p]) for p in eval_model.P_otm
        ) / (eval_model.SCALE * professor_count)
        obj2_val: float = solver.value(eval_model.W_min) / eval_model.SCALE
        obj3_val: float = sum(
            solver.value(eval_model.N_p[p]) for p in eval_model.P_otm
        ) / professor_count
        obj4_val: int = solver.value(eval_model.N_max)

        metrics: dict[str, Any] = {
            "relax_obj1": 0.0, "relax_obj2": 0.0, "relax_obj3": 0,
            "result_obj_1": format_objective("1", obj1_val),
            "result_obj_2": format_objective("2", obj2_val),
            "result_obj_3": format_objective("3", obj3_val),
            "result_obj_4": format_objective("4", obj4_val),
            "final_status": final_status,
            "total_execution_time": round(time.perf_counter() - start_time, 2),
            "solver_total_time": round(solver.wall_time, 2)
        }

        # Uma só resolução dá os quatro valores: todas as etapas herdam o
        # status e o valor final.
        for i in range(1, 5):
            metrics[f"max_time_obj_{i}"] = 0.0
            metrics[f"time_obj_{i}"] = 0.0
            metrics[f"status_obj_{i}"] = final_status
            metrics[f"stage_result_obj_{i}"] = metrics[f"result_obj_{i}"]
            eval_model.stage_statuses[str(i)] = final_status

        eval_model.final_status = final_status

        self.logger.header("Evaluation Complete")
        self.logger.log(f"Global Satisfaction (Obj 1)   : {metrics['result_obj_1']}")
        self.logger.log(f"Satisfaction Balance (Obj 2)  : {metrics['result_obj_2']}")
        self.logger.log(f"Global Fragmentation (Obj 3)  : {metrics['result_obj_3']}")
        self.logger.log(f"Fragmentation Balance (Obj 4) : {metrics['result_obj_4']}")

        eval_model.metrics = metrics
        self.last_eval_model = eval_model
        return metrics

    # “Com efeito, de tal modo Deus amou o mundo, que lhe deu Seu Filho único,
    # para que todo o que Nele crer não pereça, mas tenha a vida eterna. Pois
    # Deus não enviou o Filho ao mundo para condená-lo, mas para que o mundo
    # seja salvo por Ele.”
    # Jo 3,16-17

    def compare_solutions(self, solutions: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
        """Avalia cada solução e monta as tabelas de comparação.

        Returns:
            "global_comparison" (uma linha por solução) e
            "professors_comparison" (uma por professor). Uma solução inválida
            vira FAILED com "Motivo" e some da tabela por professor, sem
            derrubar a comparação.

        Raises:
            DataValidationError: Menos de duas soluções ou mais de
                MAX_COMPARED_SOLUTIONS.
        """
        if len(solutions) < 2:
            raise DataValidationError([Problem(
                code=Code.A3,
                problem=f"Apenas {len(solutions)} arquivo(s) de solução foram enviados.",
                fix="Envie ao menos duas soluções para comparar.",
            )])

        if len(solutions) > self.MAX_COMPARED_SOLUTIONS:
            raise DataValidationError([Problem(
                code=Code.A3,
                problem=f"{len(solutions)} arquivos de solução foram enviados.",
                fix=f"Compare no máximo {self.MAX_COMPARED_SOLUTIONS} soluções por vez.",
            )])

        self.logger.header(f"Benchmarking {len(solutions)} Solutions")
        global_records: list[dict[str, Any]] = []

        prof_dfs: list[pd.DataFrame | pd.Series] = []

        for name, df_sol in solutions.items():
            self.logger.log(f"Running evaluation pipeline for solution: '{name}'...")
            try:
                metrics: dict[str, Any] = self.evaluate_solution(df_sol)
                eval_model = self.last_eval_model
                assert eval_model is not None

                global_records.append({
                    "Solução": name, "Status": "EVALUATED", "Motivo": None,
                    "Satisfação global (Obj 1)": metrics.get("result_obj_1"),
                    "Equilíbrio da satisfação (Obj 2)": metrics.get("result_obj_2"),
                    "Fragmentação global (Obj 3)": metrics.get("result_obj_3"),
                    "Equilíbrio da fragmentação (Obj 4)": metrics.get("result_obj_4"),
                })

                reporter = SolutionReporter(eval_model, staged=False)
                df_profs: pd.DataFrame = reporter.get_profs_results_df()

                # Os gráficos de distribuição agrupam e filtram por estas
                # colunas: não remova nenhuma.
                df_profs_subset: pd.DataFrame | pd.Series = df_profs[[
                    "Professor", "Categoria", "Carga horária atribuída — média",
                    "Peso anual médio (W_p)", "Disciplinas diferentes (N_p)",
                    PREASSIGNED_DISCS_COLUMN, PDS_COLUMN,
                    "Carga horária excedente (TO_p)", "Desbalanceamento (Δ_p)"
                ]].copy()

                df_profs_subset.columns = [
                    "Professor", "Categoria", f"Carga média [{name}]", f"Peso [{name}]",
                    f"Disciplinas [{name}]", f"Pré-atribuídas [{name}]", f"PDS [{name}]",
                    f"Excedente [{name}]",
                    f"Desbalanceamento [{name}]"
                ]
                prof_dfs.append(df_profs_subset)

            # Só erro de domínio é culpa do arquivo; o resto é bug e deve subir.
            except PDTFModelError as exc:
                self.logger.log(
                    f"Failed to evaluate solution '{name}': {exc}"
                    + "".join(
                        f"\n  - [{problem.code.value}] "
                        + ", ".join(
                            f"{target.sheet.value}:{target.line}" for target in problem.targets
                        )
                        for problem in exc.problems
                    ),
                    level="ERROR",
                )
                global_records.append({
                    "Solução": name, "Status": "FAILED", "Motivo": failure_reason(exc),
                    "Satisfação global (Obj 1)": None, "Equilíbrio da satisfação (Obj 2)": None,
                    "Fragmentação global (Obj 3)": None, "Equilíbrio da fragmentação (Obj 4)": None,
                })

        df_global_comp = pd.DataFrame(global_records)
        df_profs_comp = pd.DataFrame()

        if prof_dfs:
            indexed_dfs: list[pd.DataFrame] = [
                (df.to_frame() if isinstance(df, pd.Series) else df)
                .set_index(["Professor", "Categoria"])
                for df in prof_dfs
            ]
            df_profs_comp = pd.concat(indexed_dfs, axis=1, join="outer").reset_index()

        self.logger.header("Comparison Complete")
        self.logger.log(f"Successfully benchmarked {len(solutions)} solutions.")

        return {"global_comparison": df_global_comp, "professors_comparison": df_profs_comp}
