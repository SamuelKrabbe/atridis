from collections import defaultdict
import pandas as pd

from src.utils.exceptions import DataValidationError
from src.data.loader import IDataLoader
from src.data.printer import DataPrinter
from src.data.constants import Constants

class Data:
    def __init__(
            self, 
            loader: IDataLoader, 
            ) -> None:
        self._loader: IDataLoader = loader
        self._build_sets()
        self._build_parameters()
        self._verify_data()
        self._printer: DataPrinter = DataPrinter(self._loader, self)

        # Dados originais
        self.disciplinas: pd.DataFrame = self._loader.disciplinas
        self.professores: pd.DataFrame = self._loader.professores
        self.turmas: pd.DataFrame = self._loader.turmas
        self.preferencias: pd.DataFrame = self._loader.preferencias
        self.pode_lecionar: pd.DataFrame = self._loader.pode_lecionar

    def _build_sets(self) -> None:
        loader: IDataLoader = self._loader

        self.semestres: list[int] = Constants.SEMESTRES

        self.prof_para_id: dict[str, int] = {
                prof: int(prof_id) 
                for prof_id, prof in zip(
                    loader.professores.index,
                    loader.professores[Constants.PROF]
                    )
                }
        self.id_para_prof: dict[int, str] = {
                int(prof_id): prof 
                for prof_id, prof in zip(
                    loader.professores.index,
                    loader.professores[Constants.PROF]
                    )
                }
        
        self.disc_para_id: dict[str, int] = {
                disc: int(disc_id) 
                for disc_id, disc in zip(
                    loader.disciplinas.index,
                    loader.disciplinas[Constants.DISC]
                    )
                }
        self.id_para_disc: dict[int, str] = {
                int(disc_id): disc 
                for disc_id, disc in zip(
                    loader.disciplinas.index,
                    loader.disciplinas[Constants.DISC]
                    )
                }
        
        self.turma_para_id: dict[tuple[int, int, int], int] = {
                (
                    int(turma_num),
                    self.disc_para_id[str(disc)],
                    int(semestre)
                ): int(turma_id)
                for turma_id, semestre, disc, turma_num in zip(
                    loader.turmas.index,
                    loader.turmas[Constants.TURMA_SEM],
                    loader.turmas[Constants.TURMA_DISC],
                    loader.turmas[Constants.TURMA_NUM]
                    )
                }

        self.id_para_turma: dict[int, tuple[int, int, int]] = {
                turma_id: (
                    int(turma_num),
                    self.disc_para_id[str(disc)],
                    int(semestre)
                )
                for turma_id, semestre, disc, turma_num in zip(
                    loader.turmas.index,
                    loader.turmas[Constants.TURMA_SEM],
                    loader.turmas[Constants.TURMA_DISC],
                    loader.turmas[Constants.TURMA_NUM]
                    )
                }

        self.pre_atrib: dict[int, int] = {
                turma_id: self.prof_para_id[prof]
                for turma_id, prof in zip(
                    loader.turmas.index,
                    loader.turmas[Constants.TURMA_PRE_ATRIB]
                    )
                if prof != 0 and prof in self.prof_para_id
                }

        self.prof_pref: dict[tuple[int, int], int] = {
                (
                    self.prof_para_id[prof], 
                    self.turma_para_id[
                        turma_num, 
                        self.disc_para_id[disc], 
                        int(semestre)
                    ]
                ): pref
                for prof, semestre, disc, turma_num, pref in zip(
                    loader.preferencias[Constants.PREF_PROF],
                    loader.preferencias[Constants.PREF_SEM],
                    loader.preferencias[Constants.PREF_DISC],
                    loader.preferencias[Constants.PREF_TURMA_NUM],
                    loader.preferencias[Constants.PREF]
                    )
                if prof in self.prof_para_id and 
                    (
                    turma_num, 
                    self.disc_para_id[disc], 
                    int(semestre)
                    ) in self.turma_para_id
                }

    def _build_parameters(self) -> None:
        loader: IDataLoader = self._loader

        # === Valores default ===

        # E^(max)_def ∈ N – carga horária excedente máxima anual default
        self.E_max_def: float = loader.default_ch_exc_max

        # ∆^(max)_def ∈ N – desbalanceamento máximo default
        self.Delta_max_def: float = loader.default_delta_max

        # R^(max)_def ∈ N – repetição máxima de disciplina no ano default 
        self.R_max_def: int = loader.default_rep_max_disc

        # PDS^(max)_def ∈ N – repetição máxima de PDS no semestre default
        self.PDS_max_def: int = loader.default_rep_max_pds

        # A_ps ∈ {0, 1} – 1 se o professor p está ativo no semestre s
        self.A: dict[tuple[int, int], int] = {
                (prof_id, semestre): int(active)
                for semestre in self.semestres
                for prof_id, active in zip(
                    loader.professores.index,
                    loader.professores[f"{Constants.PROF_ATIVO} {semestre}"],
                    )
                }

        # CHS^(min)_ps – carga horária mínima do professor p no semestre s
        self.CHS_min_ps: dict[tuple[int, int], int] = {
                (prof_id, semestre): int(CHS_min_ps)
                for semestre in self.semestres
                for prof_id, CHS_min_ps in zip(
                    loader.professores.index,
                    loader.professores[f"{Constants.PROF_CH_MIN_SEM} {semestre}"],
                    )
                }

        # CHA^(min)_p – carga horária mínima anual do professor p
        self.CHA_min_p: dict[int, int] = {
                prof_id: sum(
                    int(CHS_min_ps)
                    for (prof_id, _), CHS_min_ps in self.CHS_min_ps.items()
                    if prof_id == prof_id
                    )
                for prof_id in loader.professores.index
                }

        # E^(max)_p – carga horária excedente máxima anual do professor p
        self.E_max_p: dict[int, int] = {
                prof_id: int(E_max_p)
                for prof_id, E_max_p in zip(
                    loader.professores.index,
                    loader.professores[Constants.PROF_EXC_MAX],
                    )
                }

        # ∆^(max)_p – desbalanceamento máximo permitido ao professor p
        self.Delta_max_p: dict[int, int] = {
                prof_id: int(Delta_max_p)
                for prof_id, Delta_max_p in zip(
                    loader.professores.index,
                    loader.professores[Constants.PROF_DELTA_MAX],
                    )
                }

        # R^(max)_p ∈ N – repetição máxima de disciplina permitida no ano ao professor p, ∀p ∈ P
        # TODO: self.R_max_p: dict[int, int] = {}

        # HA_d – horas-aula por semana da disciplina d
        self.HA_d: dict[int, int] = {
                disc_id: int(HA_d)
                for disc_id, HA_d in zip(
                    loader.disciplinas.index,
                    loader.disciplinas[Constants.DISC_HA],
                    )
                }

        # s(t) – semestre ao qual a turma t pertence
        self.semestre_t: dict[int, int] = {
                turma_id: int(semestre)
                for turma_id, semestre in zip(loader.turmas.index, loader.turmas[Constants.TURMA_SEM])
                }

        # d(t) – disciplina à qual a turma t pertence
        self.disc_t: dict[int, int] = {
                turma_id: self.disc_para_id[disc]
                for turma_id, disc in zip(loader.turmas.index, loader.turmas[Constants.TURMA_DISC])
                }

        # L_pd ∈ {0, 1} – professor p pode leciona a disciplina d
        self.L_pd: dict[tuple[int, int], int] = {
                (
                    self.prof_para_id[prof], 
                    self.disc_para_id[disc]
                 ): int(loader.pode_lecionar.loc[prof, disc])
                for prof in loader.pode_lecionar.index
                for disc in loader.pode_lecionar.columns
                }

        # V_tp ∈ {0, ..., 10} – valor da atribuição da turma t ao professor p
        self.V_tp: dict[tuple[int, int], int] = {}

        valor: int
        pref: int
        semestre: int
        disc_id: int

        # Dicionário de consulta para disciplina e semestre das turmas
        turma_metadados: dict[int, tuple[str, int]] = {
            turma_id: (
                self.id_para_disc[self.id_para_turma[turma_id][1]],
                self.id_para_turma[turma_id][2]
            )
            for turma_id in loader.turmas.index
        }

        # Dicionário de consulta para turmas da mesma disciplina e semestre
        turma_id_groups: dict[tuple[str, int], list] = defaultdict(list)
        for turma_id in loader.turmas.index:
            disc, semestre = turma_metadados[turma_id]
            turma_id_groups[(disc, semestre)].append(turma_id)

        # Para cada professor...
        for prof_id in loader.professores.index:
            # e cada turma...
            for turma_id in loader.turmas.index:

                # Obtém a preferência do professor p pela turma t e seus metadados
                pref = self.prof_pref.get((prof_id, turma_id), 0)
                disc, semestre = turma_metadados[turma_id]

                # Se o professor p não está ativo no semestre s...
                if not self.A.get((prof_id, semestre), 0):
                    # então a turma t não pode ser atribuída ao professor p
                    valor = Constants.VAL_ZERO

                # Caso contrário, se a turma t possui um professor pré-atribuído...
                elif turma_id in self.pre_atrib:
                    # e esse professor é o professor p...
                    if self.pre_atrib[turma_id] == prof_id:
                        # então a turma t é atribuída ao professor p,
                        # mesmo que ele não possa ministrá-la
                        valor = Constants.VAL_PRE_ATRIB
                    else:
                        # caso contrário, a turma t não é atribuída ao professor p
                        valor = Constants.VAL_ZERO

                # Caso contrário, se o professor p escolheu a turma t...
                elif pref > 0:
                    # então a turma t pode ser atribuída ao professor p,
                    # mesmo que ele não possa ministrá-la
                    valor = max(pref, Constants.VAL_PREF_MIN)

                # Caso contrário...
                else:
                    turmas_ids = turma_id_groups[(disc, semestre)]

                    prefer_other_turma = any(
                        self.prof_pref.get((prof_id, c_id), 0) > 0
                        for c_id in turmas_ids if c_id != turma_id
                    )

                    # Se o professor p escolheu outra turma da mesma disciplina
                    # no semestre s...
                    if prefer_other_turma:
                        # a turma t pode ser atribuída ao professor p,
                        # mesmo sem preferência explícita
                        valor = Constants.VAL_PREF_MIN
                    else:
                        # caso contrário, a turma t pode ser atribuída ao professor p
                        # apenas se ele puder ministrar a disciplina
                        disc_id = self.disc_para_id[disc]
                        valor = self.L_pd.get((prof_id, disc_id), 0)

                self.V_tp[(turma_id, prof_id)] = valor

    def _verify_data(self) -> None:
        loader: IDataLoader = self._loader
        errors: list[str] = []

        turmas_by_semestre: dict[int, list[int]] = defaultdict(list)
        for turma_id, semestre in self.semestre_t.items():
            turmas_by_semestre[semestre].append(turma_id)

        def valored_workload(turma_ids: list[int], prof_id: int) -> int:
            return sum(
                self.HA_d[self.disc_t[turma_id]]
                for turma_id in turma_ids
                if self.V_tp.get((turma_id, prof_id), 0) > Constants.VAL_ZERO
            )

        total_CHA_min_p: int = sum(self.CHA_min_p.values())
        total_disc_num_turmas: pd.Series = (
            loader.disciplinas[[
                f"{Constants.DISC_NUM_TURMAS} 1",
                f"{Constants.DISC_NUM_TURMAS} 2"
            ]].astype(int)
        ).sum(axis=1)
        total_HA_d: int = (
            loader.disciplinas[Constants.DISC_HA]
            .multiply(total_disc_num_turmas)
            .sum().item()
        )

        # V1
        if total_CHA_min_p > total_HA_d:
            errors.append(
                f"A carga horária anual mínima total ({total_CHA_min_p}) "
                f"excede a carga horária total das disciplinas ({total_HA_d})"
            )

        # V2
        total_E_max_p: int = sum(self.E_max_p.values())
        upper_bound = total_CHA_min_p + total_E_max_p
        if total_HA_d > upper_bound:
            errors.append(
                f"A carga horária total das disciplinas ({total_HA_d}) "
                f"excede a carga horária anual mínima total ({total_CHA_min_p}) "
                f"somada ao excesso máximo permitido ({total_E_max_p}) = {upper_bound}"
            )

        # V3
        for turma_id in loader.turmas.index:
            if not any(
                self.V_tp.get((turma_id, p_id), 0) > 0
                for p_id in loader.professores.index
            ):
                errors.append(
                    f"Turma {turma_id} não possui nenhum professor com valor > 0"
                )

        for prof_id in loader.professores.index:
            prof = self.id_para_prof[prof_id]

            # V4
            total_annual = valored_workload(list(loader.turmas.index), prof_id)
            min_annual: int = self.CHA_min_p[prof_id]
            if min_annual > total_annual:
                errors.append(
                    f"A carga horária anual mínima do professor {prof} ({min_annual}) "
                    f"excede a carga horária total das disciplinas com valor positivo ({total_annual})"
                )

            # V5
            Delta_max_p: int = self.Delta_max_p[prof_id]
            for semestre, turma_ids in turmas_by_semestre.items():
                if not self.A.get((prof_id, semestre), 0):
                    continue

                total_semestre = valored_workload(turma_ids, prof_id)
                min_semestre: int = self.CHS_min_ps[prof_id, semestre]
                difference: int = min_semestre - Delta_max_p
                if difference > total_semestre:
                    errors.append(
                        f"A carga horária mínima do professor {prof} no semestre {semestre} "
                        f"({min_semestre}) menos o desequilíbrio máximo permitido "
                        f"({Delta_max_p}) = {difference} excede a carga horária total "
                        f"com valor positivo nesse semestre ({total_semestre})"
                    )

        if errors:
            raise DataValidationError(errors)

    def print_sets(self, target: str = "all") -> None:
        self._printer.print_sets(target)

    def print_parameters(self, target: str = "all") -> None:
        self._printer.print_parameters(target)

