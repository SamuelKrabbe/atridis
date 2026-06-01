from dataclasses import dataclass
from typing import ClassVar

@dataclass
class Constants:
    FILL_ZERO_TABLES = (
            "disciplines", "classes", "preferences",
            )

    # semester: id
    SEMESTERS: ClassVar[list[int]] = [1, 2]

    # Column names
    DISCIPLINE_NAME: str = "Nome"
    DISCIPLINE_ALIAS: str = "Abreviação"
    DISCIPLINE_WORKLOAD: str = "CH"
    DISCIPLINE_NUMBER_OF_CLASSES: str = "No. turmas semestre"

    PROFESSOR_NAME: str = "Nome"
    PROFESSOR_ALIAS: str = "Abreviação"
    PROFESSOR_ACTIVE: str = "Ativo semestre"
    PROFESSOR_MIN_WORKLOAD: str = "CH mínima semestre"
    PROFESSOR_MAX_EXCESS_WORKLOAD: str = "CH excedente ano máxima"
    PROFESSOR_MAX_IMBALANCE: str = "Desbalanceamento máximo"

    CLASS_SEMESTER: str = "Semestre"
    CLASS_DISCIPLINE: str = "Disciplina"
    CLASS_NUMBER: str = "Turma"
    # CLASS_ALIAS: str = "Abreviação"
    CLASS_PRE_ASSIGNED: str = "Professor pré-atribuído"

    PREFERENCE_PROFESSOR: str = "Professor"
    PREFERENCE_SEMESTER: str = "Semestre"
    PREFERENCE_DISCIPLINE: str = "Disciplina"
    PREFERENCE_CLASS_NUMBER: str = "Turma"
    PREFERENCE_VALUE: str = "Preferência"

    WEIGHT_MAX: int = 10
    WEIGHT_PRE_ASSIGNED: int = 10
    WEIGHT_MIN_PREFERENCE: int = 2
    WEIGHT_ZERO: int = 0

    # Default values
    DEFAULT_MAX_EXCESS_WORKLOAD: float = 4.0
    DEFAULT_MAX_IMBALANCE: float = 4.0

