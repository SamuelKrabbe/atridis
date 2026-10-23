"""Structural and referential checks on the raw sheets (S1-S7)"""
import re
from collections import defaultdict
from typing import TYPE_CHECKING, Any, cast

import numpy as np
import pandas as pd

from src.data.constants import Constants, normalize_category
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, ErrorTarget, Problem, Sheet

if TYPE_CHECKING:
    from src.data.loader import IDataLoader


CATEGORY_BLANK_FIX: str = (
    "Preencha o código de categoria do professor. NA, N/A, NULL, None e as demais "
    "grafias que o pandas lê como vazio contam como célula em branco, então nenhuma "
    "delas pode ser um código."
)


def is_blank(val: Any) -> bool:
    """Returns whether a cell counts as empty, however pandas left it."""
    return bool(pd.isna(val)) or str(val).strip() in ("", "nan", "NAN", "NaN")


class DataValidator:
    """Structural and referential checks on the raw sheets

    Run by DataLoader before any value is used. Problems are collected rather
    than raised one by one, so a single run reports them all. V1-V5, which need
    derived parameters, live in Data instead.

    Attributes:
        problems: Everything found so far, in the order it was found
    """

    def __init__(self, loader: "IDataLoader") -> None:
        self.loader: IDataLoader = loader
        self.problems: list[Problem] = []

    def validate_structure(self) -> None:
        """Checks the column count of each schema-driven sheet.

        Must run before DataLoader._rename_columns_by_position(), which
        addresses columns by position. Header text is deliberately unchecked: a
        typo is harmless, a missing column is not.

        Raises:
            DataValidationError: A sheet has the wrong number of columns.
                Raised immediately, since every later check reads by position.
        """
        expected: list[tuple[Sheet, pd.DataFrame, list[str]]] = [
            (Sheet.DISCIPLINES, self.loader.discs, list(Constants.DISC_COLUMN_LABELS)),
            (
                Sheet.PROFESSORS, self.loader.profs,
                Constants.prof_column_labels(self.loader.semesters)
            ),
            (Sheet.CLASSES, self.loader.classes, list(Constants.CLASS_COLUMN_LABELS)),
            (Sheet.PREFERENCES, self.loader.prefs, list(Constants.PREF_COLUMN_LABELS)),
        ]

        sheet: Sheet
        df: pd.DataFrame
        labels: list[str]
        for sheet, df, labels in expected:
            actual_count: int = len(df.columns)
            if actual_count != len(labels):
                self.problems.append(Problem(
                    code=Code.S1,
                    problem=(
                        f"A planilha tem {actual_count} coluna(s), quando o esperado são "
                        f"exatamente {len(labels)}, nesta ordem: {', '.join(labels)}."
                    ),
                    fix=(
                        "Adicione ou remova colunas até que a quantidade e a ordem "
                        "coincidam. O texto do cabeçalho na linha 1 do CSV é livre."
                    ),
                    targets=(ErrorTarget(sheet=sheet),),
                ))

        if self.problems:
            raise DataValidationError(self.problems)

    def validate(self) -> None:
        """Runs every cell, row and cross-sheet check.

        Raises:
            DataValidationError: Anything failed. Carries all of it, except
                that duplicate eligibility columns abort the run early, since
                they make the later matrix checks ambiguous.
        """

        # A duplicate eligibility column comes from a duplicate alias in
        # Disciplines, the row the user can actually fix, so that runs first
        # and is reported alongside.
        self._validate_alias_uniqueness()
        problems_before_headers: int = len(self.problems)
        self._validate_unique_headers(self.loader.eligibility)

        # Duplicate columns make the later matrix checks ambiguous, so this one
        # stops the run.
        if len(self.problems) > problems_before_headers:
            raise DataValidationError(self.problems)

        self._validate_data_schema()
        self._validate_value_ranges()
        self._validate_categories()
        self._validate_table_row_uniqueness()
        self._validate_referential_integrity()
        self._validate_eligibility_matrix()

        if self.problems:
            raise DataValidationError(self.problems)

    def _validate_unique_headers(self, df: pd.DataFrame) -> None:
        """Reports (S2) a discipline that owns more than one matrix column."""
        cleaned_headers: pd.Index = df.columns.astype(str).str.replace(r'\.\d+$', '', regex=True)
        dup_mask: np.ndarray = cleaned_headers.duplicated(keep=False)
        if not dup_mask.any():
            return

        dup_cols: dict[str, list[int]] = defaultdict(list)
        # +2: the alias column is the frame's index, so it holds CSV column 1.
        for idx, (clean_name, is_dup) in enumerate(zip(cleaned_headers, dup_mask)):
            if is_dup:
                dup_cols[str(clean_name)].append(idx + 2)

        col_name: str
        positions: list[int]
        for col_name, positions in dup_cols.items():
            self.problems.append(Problem(
                code=Code.S2,
                problem=f"A disciplina '{col_name}' tem mais de uma coluna.",
                fix="Remova as colunas duplicadas, mantendo uma por disciplina.",
                targets=tuple(
                    # Headers live on CSV line 1.
                    ErrorTarget(sheet=Sheet.ELIGIBILITY, line=1, column=pos, col_key=col_name)
                    for pos in positions
                ),
            ))

    def _validate_data_schema(self) -> None:
        """Reports (S3) empty required cells and (S4) non-numeric ones."""
        def is_valid_int(val: Any) -> bool:
            if pd.isna(val):
                return False
            if isinstance(val, (int, np.integer)):
                return True
            if isinstance(val, (float, np.floating)):
                return val.is_integer()
            if isinstance(val, str):
                try:
                    f_val: float = float(val)
                    return f_val.is_integer()
                except ValueError:
                    return False
            return False

        def is_valid_numeric(val: Any) -> bool:
            if pd.isna(val):
                return False
            if isinstance(val, (int, float, np.number)):
                return True
            if isinstance(val, str):
                try:
                    float(val)
                    return True
                except ValueError:
                    return False
            return False

        # (sheet, frame, required columns, integer columns, numeric columns)
        schema_rules: list[tuple[Sheet, pd.DataFrame, list[str], list[str], list[str]]] = [
            (
                Sheet.PROFESSORS,
                self.loader.profs,
                [Constants.PROF_NAME, Constants.PROF_ALIAS, Constants.PROF_CATEGORY],
                # The caps are hours and counts, which Data reads as int: a
                # 4.5 would silently become 4.
                [Constants.PROF_MAX_DR, Constants.PROF_MAX_TO, Constants.PROF_MAX_DELTA]
                + [f"{Constants.PROF_ACTIVE} {sem}" for sem in self.loader.semesters]
                + [f"{Constants.PROF_MIN_TL} {sem}" for sem in self.loader.semesters],
                []
            ),
            (
                Sheet.DISCIPLINES,
                self.loader.discs,
                [Constants.DISC_NAME, Constants.DISC_ALIAS, Constants.DISC_H],
                [Constants.DISC_H],
                []
            ),
            (
                Sheet.CLASSES,
                self.loader.classes,
                [Constants.CLASS_SEM, Constants.CLASS_DISC, Constants.CLASS_NUM],
                [Constants.CLASS_SEM, Constants.CLASS_NUM],
                []
            ),
            (
                Sheet.PREFERENCES,
                self.loader.prefs,
                [Constants.PREF_PROF, Constants.PREF_SEM, Constants.PREF_DISC,
                 Constants.PREF_CLASS_NUM],
                [Constants.PREF_SEM, Constants.PREF_CLASS_NUM, Constants.PREF_VALUE],
                []
            )
        ]

        sheet: Sheet
        df: pd.DataFrame
        req_cols: list[str]
        int_cols: list[str]
        float_cols: list[str]
        for sheet, df, req_cols, int_cols, float_cols in schema_rules:
            for col in df.columns:
                is_req: bool = col in req_cols
                is_int: bool = col in int_cols
                is_float: bool = col in float_cols

                if not (is_req or is_int or is_float):
                    continue

                idx: int
                val: Any
                for idx, val in enumerate(df[col]):
                    # +2: header on line 1, pandas indexed from 0
                    target: ErrorTarget = ErrorTarget(sheet=sheet, line=idx + 2)

                    if is_blank(val):
                        if is_req:
                            self.problems.append(Problem(
                                code=Code.S3,
                                problem=f"A coluna '{col}' está sem valor.",
                                fix=(
                                    CATEGORY_BLANK_FIX
                                    if col == Constants.PROF_CATEGORY
                                    else "Preencha a célula ou remova a linha."
                                ),
                                targets=(target,),
                            ))
                        continue

                    if is_int and not is_valid_int(val):
                        self.problems.append(Problem(
                            code=Code.S4,
                            problem=(
                                f"O valor '{val}' na coluna '{col}' não é um número inteiro."
                            ),
                            fix="Substitua-o por um número inteiro.",
                            targets=(target,),
                        ))
                    elif is_float and not is_valid_numeric(val):
                        self.problems.append(Problem(
                            code=Code.S4,
                            problem=f"O valor '{val}' na coluna '{col}' não é um número.",
                            fix="Substitua-o por um número.",
                            targets=(target,),
                        ))

    def _validate_value_ranges(self) -> None:
        """Reports (S4) a numeric cell outside the range the model can take.

        The model's variable domains assume these ranges: a discipline of 0
        hours divides by zero when the class cap is derived, and a preference
        above WEIGHT_MAX overflows the W_p domain and shows up as a bare
        INFEASIBLE with nothing to point at. Cells that are not whole numbers
        were already reported by _validate_data_schema() and are skipped.
        """
        def as_number(val: Any) -> float | None:
            if is_blank(val):
                return None
            try:
                return float(val)
            except (TypeError, ValueError):
                return None

        semesters: list[int] = self.loader.semesters
        # (sheet, frame, column, lowest allowed, highest allowed or None, fix)
        range_rules: list[tuple[Sheet, pd.DataFrame, str, int, int | None, str]] = [
            (
                Sheet.DISCIPLINES, self.loader.discs, Constants.DISC_H, 1, None,
                "Informe a carga horária semanal da disciplina, de ao menos 1 hora.",
            ),
            # 0 states no preference, as a blank does.
            (
                Sheet.PREFERENCES, self.loader.prefs, Constants.PREF_VALUE,
                0, Constants.WEIGHT_MAX,
                f"Use uma preferência de 0 (nenhuma) a {Constants.WEIGHT_MAX}, ou remova "
                "a linha.",
            ),
            (
                Sheet.PROFESSORS, self.loader.profs, Constants.PROF_MAX_TO, 0, None,
                "Use zero ou um número positivo de horas, ou deixe a célula vazia para "
                "aplicar o padrão.",
            ),
            (
                Sheet.PROFESSORS, self.loader.profs, Constants.PROF_MAX_DELTA, 0, None,
                "Use zero ou um número positivo de horas, ou deixe a célula vazia para "
                "aplicar o padrão.",
            ),
            (
                Sheet.PROFESSORS, self.loader.profs, Constants.PROF_MAX_DR, 0, None,
                "Use zero ou um número positivo de turmas, ou deixe a célula vazia para "
                "aplicar o padrão.",
            ),
        ]
        for semester in semesters:
            range_rules.append((
                Sheet.PROFESSORS, self.loader.profs, f"{Constants.PROF_ACTIVE} {semester}",
                0, 1, "Use 1 para um professor ativo no semestre e 0 para um inativo.",
            ))
            range_rules.append((
                Sheet.PROFESSORS, self.loader.profs, f"{Constants.PROF_MIN_TL} {semester}",
                0, None, "Use zero ou um número positivo de horas.",
            ))

        for sheet, df, col, lowest, highest, fix in range_rules:
            for idx, val in enumerate(df[col]):
                number: float | None = as_number(val)
                # Every column here is an integer one, so a fraction (or inf)
                # was already reported by the schema pass.
                if number is None or not number.is_integer():
                    continue
                if number < lowest or (highest is not None and number > highest):
                    allowed: str = (
                        f"entre {lowest} e {highest}" if highest is not None
                        else f"de no mínimo {lowest}"
                    )
                    self.problems.append(Problem(
                        code=Code.S4,
                        problem=(
                            f"O valor '{val}' na coluna '{col}' está fora do intervalo "
                            f"permitido ({allowed})."
                        ),
                        fix=fix,
                        targets=(ErrorTarget(sheet=sheet, line=idx + 2),),
                    ))

    def _validate_categories(self) -> None:
        """Reports (S4) a category code the API cannot carry intact.

        One spelled like pandas' empty cell would read as blank, and the
        excluded categories travel as a single comma-separated parameter. A
        blank one was already reported as S3.
        """
        idx: int
        val: Any
        for idx, val in enumerate(self.loader.profs[Constants.PROF_CATEGORY]):
            if is_blank(val):
                continue

            code: str = normalize_category(val)
            target: ErrorTarget = ErrorTarget(sheet=Sheet.PROFESSORS, line=idx + 2)

            if code in Constants.RESERVED_CATEGORY_CODES:
                self.problems.append(Problem(
                    code=Code.S4,
                    problem=f"A categoria '{val}' é grafada como uma célula vazia.",
                    fix=(
                        "Escolha outro código. NA, N/A, NULL, None e as demais grafias que "
                        "o pandas lê como vazio não podem nomear uma categoria."
                    ),
                    targets=(target,),
                ))
            elif "," in code:
                self.problems.append(Problem(
                    code=Code.S4,
                    problem=f"A categoria '{val}' contém uma vírgula.",
                    fix="Escolha um código sem vírgulas.",
                    targets=(target,),
                ))

    def _validate_unique_rows(
            self,
            df: pd.DataFrame,
            subset: list[str],
            entity_name: str,
            sheet: Sheet,
            row_key_column: str | None = None
            ) -> None:
        """Reports (S5) rows that repeat a key.

        Args:
            df: The frame to scan
            subset: Columns making up the key
            entity_name: Word for a row in the message, e.g. "professor"
            sheet: Sheet the error targets point at
            row_key_column: Column holding the alias the UI addresses the row
                by. None where a line number is enough.
        """
        dup_mask: pd.Series = df.duplicated(subset=subset, keep=False)
        if not dup_mask.any():
            return

        duplicates_df: pd.DataFrame = cast(pd.DataFrame, df[dup_mask])
        key: Any
        group: pd.DataFrame
        for key, group in duplicates_df.groupby(subset, observed=False):
            key_tuple: tuple[Any, ...] = key if isinstance(key, tuple) else (key,)
            key_details: list[str] = [
                f"{col}='EMPTY'" if pd.isna(val) is True else f"{col}='{val}'"
                for col, val in zip(subset, key_tuple)
            ]
            key_str: str = ", ".join(key_details)
            targets: tuple[ErrorTarget, ...] = tuple(
                ErrorTarget(
                    sheet=sheet,
                    line=int(idx) + 2,
                    # Eligibility rows are addressed by alias, not by position.
                    row_key=str(row[row_key_column]) if row_key_column else None,
                )
                for idx, row in group.iterrows()
            )
            self.problems.append(Problem(
                code=Code.S5,
                problem=f"Mais de uma linha de {entity_name} tem ({key_str}).",
                fix="Mantenha uma linha e remova as demais.",
                targets=targets,
            ))

    def _validate_alias_uniqueness(self) -> None:
        """Checks that professor and discipline aliases are unique.

        These aliases are the axes of the eligibility matrix, so a duplicate
        here shows up there too.
        """
        self._validate_unique_rows(
            self.loader.profs, [Constants.PROF_ALIAS], "professor", Sheet.PROFESSORS
        )
        self._validate_unique_rows(
            self.loader.discs, [Constants.DISC_ALIAS], "disciplina", Sheet.DISCIPLINES
        )

    def _validate_table_row_uniqueness(self) -> None:
        self._validate_unique_rows(
            self.loader.classes,
            [Constants.CLASS_SEM, Constants.CLASS_DISC, Constants.CLASS_NUM],
            "turma",
            Sheet.CLASSES
        )
        self._validate_unique_rows(
            self.loader.prefs,
            [Constants.PREF_PROF, Constants.PREF_SEM, Constants.PREF_DISC,
             Constants.PREF_CLASS_NUM],
            "preferência",
            Sheet.PREFERENCES
        )

    @staticmethod
    def _clean_alias(column: Any) -> str:
        """Drops the '.1' suffix pandas appends to a duplicate column header."""
        return re.sub(r'\.\d+$', '', str(column))

    @staticmethod
    def _as_int(val: Any) -> int | None:
        """Reads a cell as an int.

        Args:
            val: Raw cell value, of any type pandas produced

        Returns:
            The integer, or None when the cell does not hold one — a case
            _validate_data_schema has already reported
        """
        if pd.isna(val):
            return None
        try:
            return int(float(str(val).strip()))
        except ValueError:
            return None

    def _validate_referential_integrity(self) -> None:
        """Checks that aliases used in Classes and Preferences are defined."""

        valid_profs: set[str] = set(self.loader.profs[Constants.PROF_ALIAS].dropna().astype(str))
        valid_discs: set[str] = set(self.loader.discs[Constants.DISC_ALIAS].dropna().astype(str))

        # The same triple Data.class_to_id is keyed by
        valid_classes: set[tuple[int, str, int]] = set()
        for _, class_row in self.loader.classes.iterrows():
            class_semester: int | None = self._as_int(class_row[Constants.CLASS_SEM])
            class_number: int | None = self._as_int(class_row[Constants.CLASS_NUM])
            if class_semester is not None and class_number is not None:
                valid_classes.add(
                    (class_semester, str(class_row[Constants.CLASS_DISC]), class_number)
                )

        line_num: int
        row: pd.Series

        # Classes point at a discipline and maybe a preassigned professor.
        for line_num, (_, row) in enumerate(self.loader.classes.iterrows(), start=2):
            class_target: ErrorTarget = ErrorTarget(sheet=Sheet.CLASSES, line=line_num)
            disc_val: Any = row[Constants.CLASS_DISC]
            disc: str = str(disc_val)

            if disc not in valid_discs and pd.isna(disc_val) is False:
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"A turma, na coluna '{Constants.CLASS_DISC}', se refere à "
                        f"abreviação de disciplina '{disc}', que a planilha de disciplinas "
                        f"não define."
                    ),
                    fix="Adicione a disciplina à planilha de disciplinas ou corrija a abreviação.",
                    targets=(class_target,),
                ))

            preassigned: Any = row[Constants.CLASS_PREASSIGNED]
            if pd.isna(preassigned) is False and str(preassigned).strip() not in ("0", "0.0", ""):
                if str(preassigned) not in valid_profs:
                    self.problems.append(Problem(
                        code=Code.S6,
                        problem=(
                            f"A turma está pré-atribuída ao professor '{preassigned}', que a "
                            f"planilha de professores não define."
                        ),
                        fix=(
                            "Adicione o professor à planilha de professores, corrija a "
                            "abreviação ou remova a pré-atribuição."
                        ),
                        targets=(class_target,),
                    ))

        # Preferences point at a professor and a discipline.
        for line_num, (_, row) in enumerate(self.loader.prefs.iterrows(), start=2):
            pref_target: ErrorTarget = ErrorTarget(sheet=Sheet.PREFERENCES, line=line_num)
            prof_val: Any = row[Constants.PREF_PROF]
            prof: str = str(prof_val)

            disc_val = row[Constants.PREF_DISC]
            disc = str(disc_val)

            if prof not in valid_profs and pd.isna(prof_val) is False:
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"A preferência se refere à abreviação de professor '{prof}', que a "
                        f"planilha de professores não define."
                    ),
                    fix="Adicione o professor à planilha de professores ou corrija a abreviação.",
                    targets=(pref_target,),
                ))

            if disc not in valid_discs and pd.isna(disc_val) is False:
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"A preferência se refere à abreviação de disciplina '{disc}', que a "
                        f"planilha de disciplinas não define."
                    ),
                    fix="Adicione a disciplina à planilha de disciplinas ou corrija a abreviação.",
                    targets=(pref_target,),
                ))
                continue

            # Unmatched here means no class id in Data, which would drop the
            # row unreported.
            pref_semester: int | None = self._as_int(row[Constants.PREF_SEM])
            pref_class_num: int | None = self._as_int(row[Constants.PREF_CLASS_NUM])
            if (
                pref_semester is not None
                and pref_class_num is not None
                and (pref_semester, disc, pref_class_num) not in valid_classes
            ):
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"A preferência se refere à turma '{pref_class_num}' da disciplina "
                        f"'{disc}' no semestre {pref_semester}, que a planilha de turmas não "
                        f"oferece."
                    ),
                    fix="Ofereça a turma na planilha de turmas ou corrija a preferência.",
                    targets=(pref_target,),
                ))

    def _validate_eligibility_matrix(self) -> None:
        """Checks the matrix axes and cells.

        Reports duplicate professor rows (S5), aliases neither the Professors
        nor the Disciplines sheet defines (S6), and cells holding anything but
        0, 1 or nothing (S7).
        """
        df: pd.DataFrame = self.loader.eligibility

        # The index is usually unnamed, and duplicates would be reported under
        # 'index'.
        df_reset: pd.DataFrame = df.rename_axis(Constants.PROF_ALIAS).reset_index()
        index_col: str = str(df_reset.columns[0])
        self._validate_unique_rows(
            df_reset,
            subset=[index_col],
            entity_name="professor",
            sheet=Sheet.ELIGIBILITY,
            row_key_column=index_col,
        )

        valid_profs: set[str] = set(self.loader.profs[Constants.PROF_ALIAS].dropna().astype(str))
        valid_discs: set[str] = set(self.loader.discs[Constants.DISC_ALIAS].dropna().astype(str))

        # The alias column occupies CSV column 1, so the first discipline
        # column is column 2.
        column_positions: dict[str, int] = {}
        pos: int
        raw_col: Any
        for pos, raw_col in enumerate(df.columns, start=2):
            column_positions.setdefault(self._clean_alias(raw_col), pos)

        row_lines: dict[str, int] = {}
        prof_row: Any
        for pos, prof_row in enumerate(df.index, start=2):
            row_lines.setdefault(str(prof_row), pos)

        # A duplicated axis is already reported above; the set difference would
        # pile on.
        if df.index.is_unique:
            invalid_profs: set[str] = set(df.index.astype(str)) - valid_profs
            if invalid_profs:
                listed: str = ", ".join(f"'{alias}'" for alias in sorted(invalid_profs))
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"A matriz tem linhas para abreviações de professor que a planilha "
                        f"de professores não define: {listed}."
                    ),
                    fix="Adicione os professores à planilha de professores ou remova as linhas.",
                    targets=tuple(
                        ErrorTarget(
                            sheet=Sheet.ELIGIBILITY,
                            line=row_lines[alias],
                            row_key=alias,
                        )
                        for alias in sorted(invalid_profs)
                    ),
                ))

        if df.columns.is_unique:
            invalid_discs: set[str] = {
                self._clean_alias(col) for col in df.columns
            } - valid_discs
            if invalid_discs:
                listed = ", ".join(f"'{alias}'" for alias in sorted(invalid_discs))
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"A matriz tem colunas para abreviações de disciplina que a planilha "
                        f"de disciplinas não define: {listed}."
                    ),
                    fix="Adicione as disciplinas à planilha de disciplinas ou remova as colunas.",
                    targets=tuple(
                        ErrorTarget(
                            sheet=Sheet.ELIGIBILITY,
                            line=1,
                            column=column_positions[alias],
                            col_key=alias,
                        )
                        for alias in sorted(invalid_discs)
                    ),
                ))

        # E_pd is used directly as the fallback W_cp weight, so an unnoticed 5
        # here would quietly outrank a stated preference.
        valid_values: set[Any] = {0, 1, 0.0, 1.0, '0', '1'}

        col: Any
        for col in df.columns:
            disc_clean: str = self._clean_alias(col)
            series_dict: dict[Any, Any] = df[col].to_dict()

            prof_alias: Any
            val: Any
            for prof_alias, val in series_dict.items():
                if pd.isna(val) is True or str(val).strip() == "":
                    continue

                if val not in valid_values:
                    prof_str: str = str(prof_alias)
                    line: int | None = row_lines.get(prof_str)
                    column: int | None = column_positions.get(disc_clean)

                    self.problems.append(Problem(
                        code=Code.S7,
                        problem=(
                            f"A célula do professor '{prof_str}' com a disciplina "
                            f"'{disc_clean}' contém '{val}'."
                        ),
                        fix="Use 1, 0 ou uma célula vazia.",
                        # A position is missing only when an axis is
                        # already reported broken.
                        targets=(
                            (ErrorTarget(
                                sheet=Sheet.ELIGIBILITY,
                                line=line,
                                column=column,
                                row_key=prof_str,
                                col_key=disc_clean,
                            ),)
                            if line is not None and column is not None
                            else ()
                        ),
                    ))
