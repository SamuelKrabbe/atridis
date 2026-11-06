"""Leitura e validação das cinco planilhas de entrada."""
from collections.abc import Iterable
from pathlib import Path
from typing import Any, Protocol

import pandas as pd

from src.data.constants import Constants, normalize_category
from src.data.validator import DataValidator


class IDataLoader(Protocol):
    """Atributos que Data lê de um loader."""
    default_max_TO: int
    default_max_DELTA: int
    default_max_DR: int
    default_max_PDS: int
    excluded_categories: frozenset[str]

    profs: pd.DataFrame
    discs: pd.DataFrame
    classes: pd.DataFrame
    prefs: pd.DataFrame
    eligibility: pd.DataFrame
    semesters: list[int]

class DataLoader:
    """As cinco planilhas como DataFrames, já validadas e limpas.

    A API constrói a partir dos uploads; a CLI, por from_csvs.

    Attributes:
        discs, profs, classes, prefs, eligibility: Com os nomes de coluna de
            Constants e vazios preenchidos.
        excluded_categories: Categorias fora dos objetivos, já passadas por
            normalize_category.
    """

    def __init__(
        self,
        default_max_TO: int,
        default_max_DELTA: int,
        default_max_DR: int,
        default_max_PDS: int,
        excluded_categories: Iterable[str],
        profs: pd.DataFrame,
        discs: pd.DataFrame,
        classes: pd.DataFrame,
        prefs: pd.DataFrame,
        eligibility: pd.DataFrame,
        semesters: list[int] | None = None,
        viable_solution: pd.DataFrame | None = None,
    ) -> None:
        self.default_max_TO: int = default_max_TO
        self.default_max_DELTA: int = default_max_DELTA
        self.default_max_DR: int = default_max_DR
        self.default_max_PDS: int = default_max_PDS
        self.excluded_categories: frozenset[str] = frozenset(
            normalize_category(category) for category in excluded_categories
        )

        self.profs: pd.DataFrame = profs
        self.discs: pd.DataFrame = discs
        self.classes: pd.DataFrame = classes
        self.prefs: pd.DataFrame = prefs
        self.eligibility: pd.DataFrame = eligibility
        self.semesters: list[int] = semesters if semesters is not None else [1, 2]

        self.viable_solution: pd.DataFrame | None = viable_solution

        validator = DataValidator(self)
        validator.validate_structure()
        self._rename_columns_by_position()
        self._normalize_numeric_aliases()
        validator.validate()

        self._clean_data(
            default_max_TO,
            default_max_DELTA,
            default_max_DR
        )

    @classmethod
    def from_csvs(
        cls,
        data_dir: Path,
        default_max_TO: int,
        default_max_DELTA: int,
        default_max_DR: int,
        default_max_PDS: int,
        excluded_categories: Iterable[str],
    ) -> "DataLoader":
        """Lê um diretório de CSVs, cada um achado por palavra no nome.

        As palavras são "professor", "discipline", "class", "preference",
        "eligibility" e, opcional, "viable_solution".

        Args:
            data_dir: Diretório com os CSVs.
            default_max_TO: Carga horária excedente máxima do professor com a
                célula em branco.
            default_max_DELTA: Desbalanceamento máximo do professor com a
                célula em branco.
            default_max_DR: Repetição máxima de disciplina do professor com a
                célula em branco.
            default_max_PDS: Limite de turmas de PDS por semestre.
            excluded_categories: Categorias fora dos objetivos; caixa e
                espaços nas pontas não importam.

        Raises:
            FileNotFoundError: Falta uma das cinco planilhas obrigatórias.
            DataValidationError: As planilhas falharam em S1-S7.
        """
        csv_files: list[Path] = list(data_dir.glob("*.csv"))

        def find_file_by_keyword(keyword: str, required: bool = True) -> Path | str:
            for path in csv_files:
                if keyword.lower() in path.name.lower():
                    return path
            if required:
                raise FileNotFoundError(
                    f"Could not find a CSV file "
                    f"containing '{keyword}' in {data_dir}"
                )
            return ""

        prof_path: Path | str = find_file_by_keyword("professor")
        disc_path: Path | str = find_file_by_keyword("discipline")
        class_path: Path | str = find_file_by_keyword("class")
        pref_path: Path | str = find_file_by_keyword("preference")
        elig_path: Path | str = find_file_by_keyword("eligibility")

        solution_path: Path | str = find_file_by_keyword("viable_solution", required=False)

        return cls(
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS,
            excluded_categories=excluded_categories,
            profs=pd.read_csv(prof_path),
            discs=pd.read_csv(disc_path),
            classes=pd.read_csv(class_path),
            prefs=pd.read_csv(pref_path),
            eligibility=pd.read_csv(elig_path, index_col=0),
            viable_solution=pd.read_csv(solution_path) if solution_path != "" else None,
        )

    def _rename_columns_by_position(self) -> None:
        """Seguro só depois de validate_structure(), que confere a contagem."""
        self.discs.columns = list(Constants.DISC_COLUMN_LABELS)
        self.profs.columns = Constants.prof_column_labels(self.semesters)

        # As colunas descritivas mantêm o cabeçalho original.
        class_columns: list[str] = list(self.classes.columns)
        class_columns[0] = Constants.CLASS_SEM
        class_columns[1] = Constants.CLASS_DISC
        class_columns[2] = Constants.CLASS_NUM
        class_columns[Constants.CLASS_PREASSIGNED_IDX] = Constants.CLASS_PREASSIGNED
        self.classes.columns = class_columns

        self.prefs.columns = list(Constants.PREF_COLUMN_LABELS)

    def _normalize_numeric_aliases(self) -> None:
        """Reescreve 123.0 como "123" nas colunas que citam um professor.

        Uma coluna de aliases numéricos com uma célula vazia vira float no
        pandas, e "123.0" não casaria com o alias "123" de Professores.
        """
        def as_alias(value: Any) -> Any:
            if isinstance(value, float) and value.is_integer():
                return str(int(value))
            return value

        for frame, column in (
            (self.classes, Constants.CLASS_PREASSIGNED),
            (self.prefs, Constants.PREF_PROF),
        ):
            frame[column] = frame[column].map(as_alias)

    def _clean_data(
        self,
        default_max_TO: int,
        default_max_DELTA: int,
        default_max_DR: int
    ) -> None:
        """Limite por professor vazio vira o padrão da execução; o resto, 0."""
        for attr in ["discs", "classes", "prefs"]:
            setattr(self, attr, getattr(self, attr).fillna(0))

        self.profs[Constants.PROF_CATEGORY] = (
            self.profs[Constants.PROF_CATEGORY].map(normalize_category)
        )

        self.profs[Constants.PROF_MAX_TO] = (
            self.profs[Constants.PROF_MAX_TO]
        ).fillna(default_max_TO)

        self.profs[Constants.PROF_MAX_DELTA] = (
            self.profs[Constants.PROF_MAX_DELTA]
        ).fillna(default_max_DELTA)

        self.profs[Constants.PROF_MAX_DR] = (
            self.profs[Constants.PROF_MAX_DR]
        ).fillna(default_max_DR)

        self.profs = self.profs.fillna(0)
        self.eligibility = self.eligibility.fillna(0).astype(int)
