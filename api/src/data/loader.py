from typing import Protocol
from pathlib import Path
import pandas as pd

from src.data.constants import Constants

class IDataLoader(Protocol):
    default_ch_exc_max: float
    default_delta_max: float
    default_rep_max_disc: int
    default_rep_max_pds: int

    professores: pd.DataFrame
    disciplinas: pd.DataFrame
    turmas: pd.DataFrame
    preferencias: pd.DataFrame

    # Matriz binária de quem pode lecionar o que
    pode_lecionar: pd.DataFrame

class DataLoader:
    def __init__(
        self,
        default_ch_exc_max: float,
        default_delta_max: float,
        default_rep_max_disc: int,
        default_rep_max_pds: int,

        professores: pd.DataFrame,
        disciplinas: pd.DataFrame,
        turmas: pd.DataFrame,
        preferencias: pd.DataFrame,
        pode_lecionar: pd.DataFrame,
        solucao_viavel_01: pd.DataFrame | None = None
    ):
        self.default_ch_exc_max: float = default_ch_exc_max
        self.default_delta_max: float = default_delta_max
        self.default_rep_max_disc: int = default_rep_max_disc
        self.default_rep_max_pds: int = default_rep_max_pds

        self.professores: pd.DataFrame = professores
        self.disciplinas: pd.DataFrame = disciplinas
        self.turmas: pd.DataFrame = turmas
        self.preferencias: pd.DataFrame = preferencias
        self.pode_lecionar: pd.DataFrame = pode_lecionar
        self.solucao_viavel_01: pd.DataFrame | None = solucao_viavel_01

        self._clean_data(default_ch_exc_max, default_delta_max)

    @classmethod
    def from_csvs(
        cls,
        data_dir: Path,
        default_ch_exc_max: float,
        default_delta_max: float,
        default_rep_max_disc: int,
        default_rep_max_pds: int,
    ):
        return cls(
            default_ch_exc_max=default_ch_exc_max,
            default_delta_max=default_delta_max,
            default_rep_max_disc=default_rep_max_disc,
            default_rep_max_pds=default_rep_max_pds,

            professores=pd.read_csv(data_dir / "professores.csv"),
            disciplinas=pd.read_csv(data_dir / "disciplinas.csv"),
            turmas=pd.read_csv(data_dir / "turmas.csv"),
            preferencias=pd.read_csv(data_dir / "preferencias.csv"),
            pode_lecionar=pd.read_csv(data_dir / "pode_lecionar.csv", index_col=0),
            solucao_viavel_01=pd.read_csv(data_dir / "solucao_viavel_01.csv"),
        )

    def _clean_data(self, ch_exc_max: float, max_imbalance: float) -> None:
        for attr in ["disciplinas", "turmas", "preferencias"]:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.professores[Constants.PROF_EXC_MAX] = (
                self.professores[Constants.PROF_EXC_MAX]
                ).fillna(ch_exc_max)

        self.professores[Constants.PROF_DELTA_MAX] = (
                self.professores[Constants.PROF_DELTA_MAX]
                ).fillna(max_imbalance)

        self.professores = self.professores.fillna(0)

        self.pode_lecionar = self.pode_lecionar.fillna(0).astype(int)

