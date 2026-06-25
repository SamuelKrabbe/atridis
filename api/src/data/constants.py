from dataclasses import dataclass

@dataclass
class Constants:
    # Sheet's columns' names
    DISC_NAME: str = "Nome"
    DISC_ALIAS: str = "Abreviação"
    DISC_H: str = "CH"
    DISC_NUM_SECTIONS: str = "No. turmas semestre"

    PROF_NAME: str = "Nome"
    PROF_ALIAS: str = "Abreviação"
    PROF_ACTIVE: str = "Ativo semestre"
    PROF_MIN_TL: str = "CH mínima semestre"
    PROF_MAX_TO: str = "CH excedente ano máxima"
    PROF_MAX_DELTA: str = "Desbalanceamento máximo"
    PROF_MAX_DR: str = "Repetição ano máxima"

    SECTION_SEM: str = "Semestre"
    SECTION_DISC: str = "Disciplina"
    SECTION_NUM: str = "Turma"
    SECTION_PREASSIGNED: str = "Professor pré-atribuído"

    PREF_PROF: str = "Professor"
    PREF_SEM: str = "Semestre"
    PREF_DISC: str = "Disciplina"
    PREF_SECTION_NUM: str = "Turma"
    PREF_VALUE: str = "Preferência"

    WEIGHT_MAX: int = 10
    WEIGHT_PREASSIGNED: int = 10
    WEIGHT_MIN_PREF: int = 2
    WEIGHT_ZERO: int = 0

