"""Tabelas de saída de um modelo resolvido."""
from collections import defaultdict
from typing import Any

import pandas as pd
from ortools.sat.python.cp_model import CpSolver

from src.data import Data
from src.data.constants import Constants
from src.model.model import PDTFModel
from src.utils.exceptions import ModelStateError

PREASSIGNED_DISCS_COLUMN: str = "Disciplinas pré-atribuídas (pre_p)"
PDS_COLUMN: str = "Leciona PDS (PDS_p)"


class SolutionReporter:
    """Gera, de um PDTFModel resolvido, as tabelas CSV de API e CLI.

    Os nomes de coluna são chaves que a UI indexa pela string exata: renomeie
    nos dois lados juntos (docs/language.md).

    Args:
        staged: False para uma avaliação, que resolve uma vez com tudo fixo e
            não tem status de etapa, fatores de relaxação nem gaps.
    """

    def __init__(self, model: PDTFModel, *, staged: bool = True) -> None:
        self.model: PDTFModel = model
        self.staged: bool = staged

    def solution(self) -> dict[str, Any]:
        """A atribuição como {"content": csv}.

        Raises:
            ModelStateError: O modelo não foi resolvido com sucesso.
        """
        if not self.model.solved_successfully:
            raise ModelStateError(
                "No valid solution available: the solver did not finish successfully.",
                user_message=(
                    "Nenhuma solução válida disponível: o otimizador não concluiu com sucesso."
                ),
            )
        df: pd.DataFrame = self.get_assignments_df()
        return {"content": df.to_csv(index=False)}

    def reports(self) -> dict[str, Any]:
        """As quatro tabelas de relatório, cada uma em CSV.

        Raises:
            ModelStateError: O modelo não foi resolvido com sucesso.
        """
        if not self.model.solved_successfully:
            raise ModelStateError(
                "No valid solution available: the solver did not finish successfully.",
                user_message=(
                    "Nenhuma solução válida disponível: o otimizador não concluiu com sucesso."
                ),
            )

        return {
            "execution_time_results": self.get_execution_time_metrics_df().to_csv(index=False),
            "global_results": self.get_global_result_metrics_df().to_csv(index=False),
            "professors_results": self.get_profs_results_df().to_csv(index=False),
            "distribution_results": self.get_distribution_results_df().to_csv(index=False)
        }

    def get_assignments_df(self) -> pd.DataFrame:
        """Uma linha por turma, com o professor atribuído."""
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
        """Tempo máximo e tempo gasto por etapa."""
        report_data: dict[str, list[Any]] = {
            "Métrica": [
                "Tempo máximo obj 1 [s]", "Tempo máximo obj 2 [s]",
                "Tempo máximo obj 3 [s]", "Tempo máximo obj 4 [s]",
                "Tempo total do otimizador (interno) [s]", "Tempo total de execução [s]",
                "Tempo de execução obj 1 [s]", "Tempo de execução obj 2 [s]",
                "Tempo de execução obj 3 [s]", "Tempo de execução obj 4 [s]"
            ],
            "Valor": [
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
        """Limites padrão, fatores de relaxação, status, gaps e valores.

        Sem etapas, só os limites padrão e os quatro valores finais.
        """
        metrics = self.model.metrics
        data: Data = self.model.data
        labels: dict[str, str] = {
            "1": "Satisfação global", "2": "Equilíbrio da satisfação",
            "3": "Fragmentação global", "4": "Equilíbrio da fragmentação"
        }

        # Registra a configuração da execução; a célula do professor na
        # planilha, se preenchida, prevalece sobre estes padrões.
        names: list[str] = [
            "Carga horária excedente máxima (TO)", "Desbalanceamento máximo (Δ)",
            "Repetição máxima de disciplina por ano (DR)",
            "Repetição máxima de turmas de PDS por semestre (PDS)",
        ]
        values: list[Any] = [
            data.TO_max_def, data.DELTA_max_def, data.DR_max_def, data.PDS_max_def
        ]

        if not self.staged:
            for key, label in labels.items():
                names.append(f"Valor final obj {key} ({label})")
                values.append(metrics.get(f"result_obj_{key}"))
            return pd.DataFrame({"Métrica": names, "Valor": values})

        names += [
            "Fator de relaxação obj 1 [%]", "Fator de relaxação obj 2 [%]",
            "Fator de relaxação obj 3", "Status (geral)"
        ]
        values += [
            metrics.get("relax_obj1"), metrics.get("relax_obj2"),
            metrics.get("relax_obj3"), metrics.get("final_status")
        ]

        for key, label in labels.items():
            names.append(f"Status obj {key} ({label})")
            values.append(metrics.get(f"status_obj_{key}"))

        # A diferença até o valor final é o que a folga cedeu às etapas
        # seguintes.
        for key, label in labels.items():
            names.append(f"Valor da etapa obj {key} ({label})")
            values.append(metrics.get(f"stage_result_obj_{key}"))

        for key, label in labels.items():
            names.append(f"Limite obj {key} ({label})")
            values.append(metrics.get(f"bound_obj_{key}"))

        # FEASIBLE só diz que a otimalidade não foi provada; o gap diz o quanto
        # falta.
        for key, label in labels.items():
            names.append(f"Gap absoluto obj {key} ({label})")
            values.append(metrics.get(f"abs_gap_obj_{key}"))

        for key, label in labels.items():
            names.append(f"Gap relativo obj {key} ({label}) [% do limite]")
            values.append(metrics.get(f"gap_obj_{key}"))

        for key, label in labels.items():
            names.append(f"Valor final obj {key} ({label})")
            values.append(metrics.get(f"result_obj_{key}"))

        return pd.DataFrame({"Métrica": names, "Valor": values})

    # “Não se perturbe o vosso coração. Credes em Deus, crede também em mim. Na
    # casa de meu Pai há muitas moradas. Não fora assim, e eu vos teria dito;
    # pois vou preparar-vos um lugar. Depois de ir e vos preparar um lugar,
    # voltarei e vos tomarei comigo, para que, onde eu estou, também vós
    # estejais. [...] Jesus lhe respondeu: Eu sou o Caminho, a Verdade e a Vida;
    # ninguém vem ao Pai senão por mim.”
    # Jo 14,1-3.6

    def get_profs_results_df(self) -> pd.DataFrame:
        """Uma linha por professor: limites ao lado do que recebeu.

        N_p não conta pré-atribuídas nem PDS; pre_p (disciplinas não PDS
        alcançadas só por pré-atribuição) e PDS_p (1 se leciona PDS) completam,
        de modo que N_p + pre_p + PDS_p conta cada disciplina uma vez.
        """
        data: Data = self.model.data
        solver: CpSolver = self.model.solver
        results: list[dict[str, Any]] = []

        PDS_ids: frozenset[int] = data.PDS_disc_ids
        # PDS_p já cobre PDS, pré-atribuída ou não.
        preassigned_discs: dict[int, set[int]] = defaultdict(set)
        for class_id, prof_id in data.preassigned.items():
            if data.d_c[class_id] not in PDS_ids:
                preassigned_discs[prof_id].add(data.d_c[class_id])

        for prof_id in data.profs.index:
            prof_alias: str = data.id_to_prof[prof_id]
            total_ATL: int = data.ATL_min_p[prof_id]
            
            m: PDTFModel = self.model
            in_STL_1 = (prof_id, 1) in m.STL_ps
            in_STL_2 = (prof_id, 2) in m.STL_ps
            assigned_STL_1: int = solver.value(m.STL_ps[prof_id, 1]) if in_STL_1 else 0
            assigned_STL_2: int = solver.value(m.STL_ps[prof_id, 2]) if in_STL_2 else 0
            assigned_total_ATL: int = solver.value(m.ATL_p[prof_id]) if prof_id in m.ATL_p else 0
            DELTA_p: int = solver.value(m.DELTA_p[prof_id]) if prof_id in m.DELTA_p else 0
            TO_p: int = solver.value(m.TO_p[prof_id]) if prof_id in m.TO_p else 0
            # Sem N_p (inativo nos dois semestres) ou sem W_p (pode ficar sem
            # turma), a célula fica vazia: um 0 pareceria resultado.
            N_p: int | None = solver.value(m.N_p[prof_id]) if prof_id in m.N_p else None
            W_p: float | None = (
                solver.value(m.W_p[prof_id]) / m.SCALE if prof_id in m.W_p else None
            )
            # Disciplina pré-atribuída que também aparece em turma livre já
            # conta em N_p; não conte de novo.
            counted: set[int] = {
                disc_id for disc_id in data.discs.index
                if (prof_id, disc_id) in m.y_pd and solver.value(m.y_pd[prof_id, disc_id])
            }
            pre_p: int = len(preassigned_discs[prof_id] - counted)
            PDS_p: int = int(any(
                solver.value(m.x_cp[class_id, prof_id])
                for class_id in data.classes.index
                if data.d_c[class_id] in PDS_ids and (class_id, prof_id) in m.x_cp
            ))

            results.append({
                "Professor": prof_alias,
                "Categoria": data.profs.at[prof_id, Constants.PROF_CATEGORY],
                "Carga horária mínima — semestre 1": data.STL_min_ps[prof_id, 1],
                "Carga horária mínima — semestre 2": data.STL_min_ps[prof_id, 2],
                "Carga horária mínima — média": round(total_ATL / 2.0, 2),
                "Carga horária atribuída — semestre 1 (STL_p1)": assigned_STL_1,
                "Carga horária atribuída — semestre 2 (STL_p2)": assigned_STL_2,
                "Carga horária atribuída — média": round(assigned_total_ATL / 2.0, 2),
                "Peso anual médio (W_p)": W_p,
                "Disciplinas diferentes (N_p)": N_p,
                PREASSIGNED_DISCS_COLUMN: pre_p,
                PDS_COLUMN: PDS_p,
                "Carga horária excedente (TO_p)": TO_p,
                "Desbalanceamento (Δ_p)": DELTA_p
            })
        df: pd.DataFrame = pd.DataFrame(results)
        # Um vazio converteria a coluna para float ("8.0 disciplinas").
        df["Disciplinas diferentes (N_p)"] = df["Disciplinas diferentes (N_p)"].astype("Int64")
        return df

    def get_distribution_results_df(self) -> pd.DataFrame:
        """Uma linha por turma atribuída, com professor e peso."""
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
                        "Semestre": semester,
                        "Disciplina": data.id_to_disc[disc_id], 
                        "Turma": class_num,
                        "Carga horária da disciplina (H_d)": data.H_d[disc_id],
                        "Peso da turma (W_cp)": data.W_cp[class_id, prof_id], 
                        "Preferência": str(int(pref)) if pref is not None else None,
                    })
        df: pd.DataFrame = pd.DataFrame(results)
        return df.sort_values(by=["Professor", "Semestre", "Disciplina", "Turma"])
