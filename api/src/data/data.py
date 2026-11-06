"""Derivação dos índices e parâmetros do modelo a partir das planilhas."""
from collections import defaultdict
from typing import Any, cast

import pandas as pd

from src.data.constants import Constants, is_empty_optional
from src.data.loader import IDataLoader
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


class Data:
    """Transforma os CSVs validados nos índices e parâmetros do modelo.

    O resto do pipeline usa ids inteiros; os aliases do CSV só existem nos
    mapas id<->alias daqui. Os parâmetros do modelo (A_ps, STL_min_ps,
    ATL_min_p, TO_max_p, DELTA_max_p, DR_max_p, P_exc, P_atrib, P_otm, H_d,
    s_c, d_c, E_pd, W_cp) têm os nomes da monografia e são documentados em
    _build_params().

    Attributes:
        preassigned: id da turma -> id do professor pré-atribuído.
        prof_pref: (id do professor, id da turma) -> preferência declarada.
        PDS_disc_ids: Ids das disciplinas PDS; vazio se não há nenhuma.
        excluded_categories: Categorias por trás de P_exc, normalizadas.
    """

    def __init__(self, loader: IDataLoader) -> None:
        """Deriva índices e parâmetros e roda V1-V5.

        Raises:
            DataValidationError: Os parâmetros derivados falham em V1-V5.
        """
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
        """Monta os mapas id<->alias e as consultas de pré-atribuição.

        A chave de uma turma é (número da turma, id da disciplina, semestre).
        Não há consultas defensivas: DataValidator já garantiu que todo alias
        citado existe.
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
            if not is_empty_optional(prof_alias)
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

        # Coordenadas no CSV para os alvos de erro. O cabeçalho ocupa a linha 1
        # e os aliases a coluna 1, então os dois eixos começam em 2.
        self._eligibility_rows: dict[str, int] = {
            str(alias): line
            for line, alias in enumerate(loader.eligibility.index, start=2)
        }
        self._eligibility_columns: dict[str, int] = {
            str(alias): column
            for column, alias in enumerate(loader.eligibility.columns, start=2)
        }

    def _build_params(self) -> None:
        """Deriva os parâmetros do modelo.

        Os comentários abaixo usam a notação da monografia.
        """

        loader: IDataLoader = self._loader

        # TO^(max)_def ∈ N – carga horária excedente anual máxima [padrão]
        self.TO_max_def: int = int(loader.default_max_TO)

        # ∆^(max)_def ∈ N – desbalanceamento máximo [padrão]
        self.DELTA_max_def: int = int(loader.default_max_DELTA)

        # DR^(max)_def ∈ N – repetição máxima de disciplina por ano [padrão]
        self.DR_max_def: int = int(loader.default_max_DR)

        # PDS^(max)_def ∈ N – repetição máxima de PDS por semestre [padrão]
        self.PDS_max_def: int = int(loader.default_max_PDS)

        # A_ps ∈ {0, 1} – 1 se o professor p está ativo no semestre s
        self.A_ps: dict[tuple[int, int], int] = {
            (int(cast(Any, prof_id)), semester): int(cast(Any, active))
            for semester in self.semesters
            for prof_id, active in loader.profs[f"{Constants.PROF_ACTIVE} {semester}"].items()
        }

        # STL^(min)_ps – carga horária mínima do professor p no semestre s
        self.STL_min_ps: dict[tuple[int, int], int] = {
            (int(cast(Any, prof_id)), semester): int(cast(Any, min_STL))
            for semester in self.semesters
            for prof_id, min_STL in loader.profs[f"{Constants.PROF_MIN_TL} {semester}"].items()
        }

        # ATL^(min)_p – carga horária mínima anual do professor p
        self.ATL_min_p: dict[int, int] = {
            prof_id: sum(
                int(min_STL)
                for (_prof_id, _), min_STL in self.STL_min_ps.items()
                if _prof_id == prof_id
            )
            for prof_id in loader.profs.index
        }

        # TO^(max)_p – carga horária excedente anual máxima do professor p
        self.TO_max_p: dict[int, int] = loader.profs[Constants.PROF_MAX_TO].astype(int).to_dict()

        # ∆^(max)_p – desbalanceamento máximo permitido ao professor p
        self.DELTA_max_p: dict[int, int] = (
            loader.profs[Constants.PROF_MAX_DELTA].astype(int).to_dict()
        )

        # DR^(max)_p ∈ N – repetição máxima de disciplina por ano do professor p
        self.DR_max_p: dict[int, int] = (
            loader.profs[Constants.PROF_MAX_DR]
            .astype(int)
            .to_dict()
        )

        # P^exc – professores de categoria excluída dos objetivos na execução
        self.excluded_categories: frozenset[str] = loader.excluded_categories
        self.P_exc: frozenset[int] = frozenset(
            int(cast(Any, prof_id))
            for prof_id, category in loader.profs[Constants.PROF_CATEGORY].items()
            if category in loader.excluded_categories
        )

        # P^atrib – professores que com certeza recebem turma, por carga mínima
        # (R3) ou pré-atribuição (R1). W_p divide pelo número de turmas, então
        # só existe para eles.
        self.P_atrib: frozenset[int] = frozenset(
            prof_id for prof_id, min_ATL in self.ATL_min_p.items() if min_ATL > 0
        ) | frozenset(self.preassigned.values())

        # P^otm – professores que entram nos quatro objetivos
        self.P_otm: frozenset[int] = self.P_atrib - self.P_exc

        # H_d – horas semanais da disciplina d
        self.H_d: dict[int, int] = loader.discs[Constants.DISC_H].astype(int).to_dict()

        # s(c) – semestre da turma c
        self.s_c: dict[int, int] = loader.classes[Constants.CLASS_SEM].astype(int).to_dict()

        # d(c) – disciplina da turma c
        self.d_c: dict[int, int] = cast(
            Any,
            loader.classes[Constants.CLASS_DISC]
            .map(cast(Any, self.disc_to_id))
            .to_dict()
        )

        # E_pd ∈ {0, 1} – 1 se o professor p é elegível para a disciplina d
        self.E_pd: dict[tuple[int, int], int] = {
            (
                self.prof_to_id[str(prof_alias)],
                self.disc_to_id[str(disc_alias)]
            ): int(val)
            for prof_alias, row in loader.eligibility.iterrows()
            for disc_alias, val in row.items()
        }

        # W_cp ∈ {0, ..., 10} – peso da atribuição da turma c ao professor p
        self.W_cp: dict[tuple[int, int], int] = {}
        weight: int
        pref: int
        semester: int
        disc_id: int

        # id da turma -> (alias da disciplina, semestre)
        class_metadata: dict[int, tuple[str, int]] = {
            class_id: (
                self.id_to_disc[self.id_to_class[class_id][1]],
                self.id_to_class[class_id][2]
            )
            for class_id in loader.classes.index
        }

        # alias da disciplina -> turmas irmãs, para a regra 4. Inclui os dois
        # semestres: quem prefere a disciplina em um aceita lecioná-la no outro.
        class_id_groups: dict[str, list] = defaultdict(list)
        for class_id in loader.classes.index:
            disc_name, _ = class_metadata[class_id]
            class_id_groups[disc_name].append(class_id)

        # A primeira regra aplicável decide o peso:
        #   1. p inativo no semestre        -> 0 (barreira rígida)
        #   2. turma pré-atribuída          -> 10 para esse p, 0 para os demais
        #   3. p declarou preferência       -> essa preferência, no mínimo 2
        #   4. p preferiu uma turma irmã    -> 2
        #   5. caso contrário               -> E_pd (1 se elegível, senão 0)
        # Peso 0 proíbe a atribuição: PDTFModel não cria x_cp para o par, e é
        # assim que R2 é garantida.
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
                    # Nunca abaixo do peso da regra 4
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

    # “Permanecei em mim e eu permanecerei em vós. O ramo não pode dar fruto por
    # si mesmo, se não permanecer na videira. Assim também vós: não podeis
    # tampouco dar fruto, se não permanecerdes em mim. Eu sou a Videira; vós, os
    # ramos. Quem permanecer em mim e eu nele, esse dá muito fruto; porque sem
    # mim nada podeis fazer.”
    # Jo 15,4-5

    @staticmethod
    def csv_line(row_index: Any) -> int:
        """Converte o índice (base 0) de uma linha do frame na linha do CSV.

        O CSV conta o cabeçalho como linha 1.
        """
        return int(row_index) + 2

    def class_target(self, class_id: int) -> ErrorTarget:
        """Devolve a linha da turma na planilha Turmas."""
        return ErrorTarget(sheet=Sheet.CLASSES, line=self.csv_line(class_id))

    def prof_target(self, prof_id: int) -> ErrorTarget:
        """Devolve a linha do professor na planilha Professores."""
        return ErrorTarget(sheet=Sheet.PROFESSORS, line=self.csv_line(prof_id))

    def eligibility_target(self, prof_alias: str, disc_alias: str) -> ErrorTarget | None:
        """Devolve a célula de elegibilidade, ou None se um eixo não existe."""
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
        """Devolve o cabeçalho da disciplina na elegibilidade, ou None."""
        column: int | None = self._eligibility_columns.get(disc_alias)
        if column is None:
            return None
        return ErrorTarget(
            sheet=Sheet.ELIGIBILITY, line=1, column=column, col_key=disc_alias
        )

    def _run_logical_validation(self) -> None:
        """Roda as verificações V1-V5 nos parâmetros derivados.

        Pegam entradas sem solução antes do CP-SAT, com uma mensagem
        específica em vez de um INFEASIBLE seco.

        Raises:
            DataValidationError: Com todas as falhas, não só a primeira.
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

        # Um total não é culpa de uma linha só: o alvo é a planilha inteira.
        totals_targets: tuple[ErrorTarget, ...] = (
            ErrorTarget(sheet=Sheet.PROFESSORS), ErrorTarget(sheet=Sheet.CLASSES)
        )

        # (V1) a soma das ATL_min não pode exceder o total de horas das turmas.
        if total_min_ATL > total_disc_h:
            problems.append(Problem(
                code=Code.V1,
                problem=(
                    f"A carga horária mínima anual somada dos professores ({total_min_ATL} h) "
                    f"passa da carga horária total das turmas ({total_disc_h} h): não há "
                    "turmas suficientes para cumprir os mínimos."
                ),
                fix="Reduza as cargas horárias mínimas por semestre ou ofereça mais turmas.",
                targets=totals_targets,
            ))

        # (V2) o total de horas não pode exceder soma(ATL_min) + soma(TO_max).
        # Professor inativo no ano não recebe turma, então seu TO_max não conta.
        total_max_TO: int = sum(
            max_TO for prof_id, max_TO in self.TO_max_p.items()
            if any(self.A_ps[prof_id, semester] for semester in self.semesters)
        )
        abs_max_TL = total_min_ATL + total_max_TO
        if total_disc_h > abs_max_TL:
            problems.append(Problem(
                code=Code.V2,
                problem=(
                    f"A carga horária total das turmas ({total_disc_h} h) passa do máximo "
                    f"que os professores podem assumir ({abs_max_TL} h: {total_min_ATL} h de "
                    f"carga horária mínima mais {total_max_TO} h de carga horária excedente "
                    "máxima)."
                ),
                fix="Aumente a carga horária excedente máxima ou ofereça menos turmas.",
                targets=totals_targets,
            ))

        # (V3) toda turma precisa de um professor com W_cp > 0. Pré-atribuição a
        # professor inativo tem mensagem própria: a genérica apontaria a matriz
        # de elegibilidade, onde o erro não está.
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
                # A marca que falta está em algum lugar da coluna da disciplina.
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

            # (V4) carga mínima num semestre inativo não tem turma que a cumpra,
            # e ATL_min_p ainda a conta: sem este erro, ela passaria em
            # silêncio para o outro semestre.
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

            # (V4) as turmas com W_cp > 0 devem cobrir a ATL_min. Pulada se o
            # caso acima disparou: ATL_min_p conta o semestre inativo e o erro
            # se repetiria.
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

            # (V5) R5 deixa um semestre passar do outro em no máximo DELTA_max:
            # a carga anual não passa de 2 * (horas de um semestre) + DELTA_max.
            # Só vale para quem está ativo nos dois; o resto fica com V4.
            if load_in_inactive_semester or min_ATL > total_possible_ATL:
                continue
            if not all(self.A_ps.get((prof_id, semester), 0) for semester in self.semesters):
                continue
            possible_STL: dict[int, int] = {
                semester: weighted_H(classes_by_semester[semester], prof_id)
                for semester in self.semesters
            }
            scarce: int = min(possible_STL, key=lambda semester: possible_STL[semester])
            max_DELTA: int = self.DELTA_max_p[prof_id]
            reachable_ATL: int = 2 * possible_STL[scarce] + max_DELTA
            if min_ATL > reachable_ATL:
                problems.append(Problem(
                    code=Code.V5,
                    problem=(
                        f"O professor '{prof_alias}' tem carga horária mínima anual de "
                        f"{min_ATL} h, mas só pode assumir {reachable_ATL} h: no semestre "
                        f"{scarce} há só {possible_STL[scarce]} h de turmas para as quais ele "
                        f"é elegível, e o desbalanceamento máximo de {max_DELTA} h deixa o "
                        f"outro semestre chegar a no máximo "
                        f"{possible_STL[scarce] + max_DELTA} h."
                    ),
                    fix=(
                        "Reduza as cargas horárias mínimas por semestre do professor, aumente "
                        "seu desbalanceamento máximo ou amplie sua elegibilidade no semestre "
                        f"{scarce}."
                    ),
                    targets=(prof_target,),
                ))

        if problems:
            raise DataValidationError(problems)

