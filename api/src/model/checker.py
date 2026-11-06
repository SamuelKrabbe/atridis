"""Audita, regra a regra, uma solução produzida fora do otimizador."""
from typing import Any

import pandas as pd

from src.data import Data
from src.data.constants import Constants, is_empty_optional
from src.utils.problems import Code, ErrorTarget, Problem


def parse_solution_row(data: Data, row: pd.Series) -> tuple[int, int]:
    """Converte uma linha de um CSV de solução em (class_id, prof_id).

    Lê as colunas pela posição (Constants.SOLUTION_*_IDX), não pelo cabeçalho.
    SolutionChecker e SolutionEvaluator usam esta função para rejeitarem as
    mesmas linhas.

    Raises:
        IndexError: A linha tem menos colunas que o esperado.
        KeyError: Um alias ou a tripla da turma não existe na instância.
        ValueError: Turma ou Semestre não é um número.
    """
    prof_id: int = data.prof_to_id[str(row.iloc[Constants.SOLUTION_PROF_ASSIGNED_IDX]).strip()]
    disc_id: int = data.disc_to_id[str(row.iloc[Constants.SOLUTION_DISC_IDX]).strip()]
    # O pandas converte coluna int com vazios em float: "1" pode chegar "1.0".
    class_num: int = int(float(str(row.iloc[Constants.SOLUTION_CLASS_NUM_IDX]).strip()))
    semester: int = int(float(str(row.iloc[Constants.SOLUTION_SEM_IDX]).strip()))
    class_id: int = data.class_to_id[(class_num, disc_id, semester)]
    return class_id, prof_id

def unresolved_row_problem(idx: Any, exc: Exception) -> Problem:
    """Monta o A1 de uma linha que parse_solution_row() não converteu.

    Args:
        exc: O erro de parse_solution_row(). Um KeyError com um alias passa a
            nomeá-lo; o texto da exceção, em inglês, nunca é exibido.
    """
    unknown: str = ""
    if isinstance(exc, KeyError) and exc.args and isinstance(exc.args[0], str):
        # Uma célula vazia chega à consulta como a string "nan".
        if exc.args[0] == "nan":
            unknown = " Uma de suas células está vazia."
        else:
            unknown = f" A abreviação '{exc.args[0]}' não é definida nos dados de entrada."
    return Problem(
        code=Code.A1,
        problem=(
            f"A linha {Data.csv_line(idx)} da solução se refere a um semestre, disciplina, "
            f"turma ou professor que os dados de entrada não definem.{unknown}"
        ),
        fix="Corrija a linha para usar as abreviações das planilhas de entrada.",
    )


class SolutionChecker:
    """Confere uma solução pronta contra R1-R7 sem o CP-SAT.

    Recalcula cada regra à mão para listar todas as violações com seus
    valores, em vez de um único "INFEASIBLE".
    """

    def __init__(self, data: Data) -> None:
        self._data: Data = data

    def check(self, solution: pd.DataFrame) -> list[Problem]:
        """Audita uma solução, uma turma por linha.

        Returns:
            As violações na ordem das regras; vazia se a solução é válida.
            Uma linha ilegível vira um A1 e é pulada, sem parar o resto.
        """
        data: Data = self._data
        problems: list[Problem] = []
        assignment: dict[int, int] = {}  # class_id -> prof_id

        for idx, row in solution.iterrows():
            try:
                class_id, prof_id = parse_solution_row(data, row)
            except (KeyError, ValueError, IndexError) as exc:
                problems.append(unresolved_row_problem(idx, exc))
                continue

            if class_id in assignment:
                class_num, disc_id, semester = data.id_to_class[class_id]
                problems.append(Problem(
                    code=Code.A2,
                    problem=f"A turma '{class_num}' ({data.id_to_disc[disc_id]}, semestre "
                            f"{semester}) aparece mais de uma vez na solução; a repetição "
                            f"está na linha {Data.csv_line(idx)}.",
                    targets=(data.class_target(class_id),),
                ))
                continue

            assignment[class_id] = prof_id

        # (R1) duplicatas já viraram A2 acima.
        for class_id in data.classes.index:
            if class_id not in assignment:
                class_num, disc_id, semester = data.id_to_class[class_id]
                problems.append(Problem(
                    code=Code.R1,
                    problem=f"A turma '{class_num}' ({data.id_to_disc[disc_id]}, semestre "
                            f"{semester}) não foi atribuída a nenhum professor.",
                    targets=(data.class_target(class_id),),
                ))

        # (R2) W_cp zero tem três causas (Data._build_params): a pré-atribuição
        # fica com o PRE abaixo; as outras duas apontam para planilhas
        # diferentes.
        for class_id, prof_id in assignment.items():
            if data.W_cp.get((class_id, prof_id), 0) <= Constants.WEIGHT_ZERO:
                if class_id in data.preassigned:
                    continue
                class_num, disc_id, semester = data.id_to_class[class_id]
                prof_alias: str = data.id_to_prof[prof_id]
                disc_alias: str = data.id_to_disc[disc_id]
                which: str = (
                    f"a turma '{class_num}' ({disc_alias}, semestre {semester})"
                )
                targets: tuple[ErrorTarget, ...]
                if not data.A_ps.get((prof_id, semester), 0):
                    reason: str = (
                        f"O professor '{prof_alias}' recebeu {which}, mas está marcado como "
                        f"inativo no semestre {semester}."
                    )
                    targets = (data.class_target(class_id), data.prof_target(prof_id))
                else:
                    reason = f"O professor '{prof_alias}' não é elegível para {which}."
                    cell: ErrorTarget | None = data.eligibility_target(prof_alias, disc_alias)
                    targets = (
                        (data.class_target(class_id), cell)
                        if cell is not None
                        else (data.class_target(class_id),)
                    )
                # “Quem de vós que, tendo cem ovelhas e perdendo uma delas, não
                # deixa as noventa e nove no deserto e vai em busca da que se
                # perdeu, até encontrá-la? E, depois de encontrá-la, a põe nos
                # ombros, cheio de júbilo, e, voltando para casa, reúne os
                # amigos e vizinhos, dizendo-lhes: Regozijai-vos comigo, achei a
                # minha ovelha que se havia perdido. Digo-vos que assim haverá
                # maior júbilo no céu por um só pecador que fizer penitência do
                # que por noventa e nove justos que não necessitam de
                # arrependimento.”
                # Lc 15,4-7

                problems.append(Problem(code=Code.R2, problem=reason, targets=targets))

        # O modelo só vê a pré-atribuição via W_cp; uma solução externa precisa
        # ser conferida direto na planilha de Turmas.
        for class_id in data.classes.index:
            preassigned = data.classes.loc[class_id, Constants.CLASS_PREASSIGNED]
            if is_empty_optional(preassigned):
                continue

            expected_prof_id = data.prof_to_id.get(str(preassigned).strip())
            actual_prof_id = assignment.get(class_id)
            if expected_prof_id is not None and actual_prof_id != expected_prof_id:
                class_num, disc_id, semester = data.id_to_class[class_id]
                got = data.id_to_prof[actual_prof_id] if actual_prof_id is not None else "NONE"
                problems.append(Problem(
                    code=Code.PRE,
                    problem=f"A turma '{class_num}' ({data.id_to_disc[disc_id]}, semestre "
                            f"{semester}) deveria pertencer ao professor '{preassigned}', mas "
                            f"foi atribuída a '{got}'.",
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
                    problem=f"Professor '{prof_name}': carga horária anual de {ATL_p} h, "
                            f"abaixo da mínima de {data.ATL_min_p[prof_id]} h.",
                    targets=(data.prof_target(prof_id),),
                ))

            TO_p: int = ATL_p - data.ATL_min_p[prof_id]
            if TO_p > data.TO_max_p[prof_id]:
                problems.append(Problem(
                    code=Code.R4,
                    problem=f"Professor '{prof_name}': carga horária excedente de {TO_p} h, "
                            f"acima do limite de {data.TO_max_p[prof_id]} h.",
                    targets=(data.prof_target(prof_id),),
                ))

            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                DELTA_p: int = abs(STL_ps[1] - STL_ps[2])
                if DELTA_p > data.DELTA_max_p[prof_id]:
                    problems.append(Problem(
                        code=Code.R5,
                        problem=f"Professor '{prof_name}': desbalanceamento de {DELTA_p} h "
                                f"entre os semestres, acima do limite de "
                                f"{data.DELTA_max_p[prof_id]} h.",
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
                        code=Code.R6,
                        problem=f"Professor '{prof_name}', semestre {semester}: {pds_count} "
                                f"turmas de {pds_names}, acima do limite de "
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
                        code=Code.R7,
                        problem=f"Professor '{prof_name}': {count} turmas de "
                                f"'{data.id_to_disc[disc_id]}', acima do limite de "
                                f"{data.DR_max_p[prof_id]}.",
                        targets=(data.prof_target(prof_id),),
                    ))

        return problems
