from dataclasses import dataclass
from typing import ClassVar

@dataclass
class Constants:
    # semestre: id
    SEMESTRES: ClassVar[list[int]] = [1, 2]

    # Nome das colunas das planilhas
    DISC_NOME: str = "Nome"
    DISC: str = "Abreviação"
    DISC_HA: str = "CH"
    DISC_NUM_TURMAS: str = "No. turmas semestre"

    PROF_NOME: str = "Nome"
    PROF: str = "Abreviação"
    PROF_ATIVO: str = "Ativo semestre"
    PROF_CH_MIN_SEM: str = "CH mínima semestre"
    PROF_EXC_MAX: str = "CH excedente ano máxima"
    PROF_DELTA_MAX: str = "Desbalanceamento máximo"

    TURMA_SEM: str = "Semestre"
    TURMA_DISC: str = "Disciplina"
    TURMA_NUM: str = "Turma"
    TURMA_PRE_ATRIB: str = "Professor pré-atribuído"

    PREF_PROF: str = "Professor"
    PREF_SEM: str = "Semestre"
    PREF_DISC: str = "Disciplina"
    PREF_TURMA_NUM: str = "Turma"
    PREF: str = "Preferência"

    VAL_MAX: int = 10
    VAL_PRE_ATRIB: int = 10
    VAL_PREF_MIN: int = 2
    VAL_ZERO: int = 0

