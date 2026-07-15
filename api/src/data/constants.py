from dataclasses import dataclass

@dataclass
class Constants:
    # Sheet's columns' names
    DISC_NAME: str = "Nome"
    DISC_ALIAS: str = "Abreviação"
    DISC_H: str = "CH"
    DISC_NUM_CLASSES: str = "No. turmas semestre"

    PROF_NAME: str = "Nome"
    PROF_ALIAS: str = "Abreviação"
    PROF_ACTIVE: str = "Ativo semestre"
    PROF_MIN_TL: str = "CH mínima semestre"
    PROF_MAX_TO: str = "CH excedente ano máxima"
    PROF_MAX_DELTA: str = "Desbalanceamento máximo"
    PROF_MAX_DR: str = "Repetição ano máxima"

    CLASS_SEM: str = "Semestre"
    CLASS_DISC: str = "Disciplina"
    CLASS_NUM: str = "Turma"
    CLASS_PREASSIGNED: str = "Professor pré-atribuído"

    PREF_PROF: str = "Professor"
    PREF_SEM: str = "Semestre"
    PREF_DISC: str = "Disciplina"
    PREF_CLASS_NUM: str = "Turma"
    PREF_VALUE: str = "Preferência"

    SOLUTION_SEM = "Semestre"
    SOLUTION_DISC = "Disciplina"
    SOLUTION_CLASS_NUM = "Turma"
    SOLUTION_PROF_ASSIGNED: str = "Professor atribuído"

    WEIGHT_MAX: int = 10
    WEIGHT_PREASSIGNED: int = 10
    WEIGHT_MIN_PREF: int = 2
    WEIGHT_ZERO: int = 0

