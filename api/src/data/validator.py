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
    "Fill in the professor's category code. NA, N/A, NULL, None and the other "
    "spellings pandas reads as empty count as blank, so none of them can be a code."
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
                        f"The spreadsheet has {actual_count} column(s), expected exactly "
                        f"{len(labels)}, in this order: {', '.join(labels)}."
                    ),
                    fix=(
                        "Add or remove columns until the count and the order match. The "
                        "header text on CSV line 1 is free."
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
                problem=f"Discipline '{col_name}' has more than one column.",
                fix="Remove the duplicate columns, keeping one per discipline.",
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
                [Constants.PROF_MAX_DR]
                + [f"{Constants.PROF_ACTIVE} {sem}" for sem in self.loader.semesters]
                + [f"{Constants.PROF_MIN_TL} {sem}" for sem in self.loader.semesters],
                [Constants.PROF_MAX_TO, Constants.PROF_MAX_DELTA]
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
                                problem=f"Column '{col}' has no value.",
                                fix=(
                                    CATEGORY_BLANK_FIX
                                    if col == Constants.PROF_CATEGORY
                                    else "Fill the cell, or delete the row."
                                ),
                                targets=(target,),
                            ))
                        continue

                    if is_int and not is_valid_int(val):
                        self.problems.append(Problem(
                            code=Code.S4,
                            problem=(
                                f"Value '{val}' in column '{col}' is not a whole number."
                            ),
                            fix="Replace it with a whole number.",
                            targets=(target,),
                        ))
                    elif is_float and not is_valid_numeric(val):
                        self.problems.append(Problem(
                            code=Code.S4,
                            problem=f"Value '{val}' in column '{col}' is not a number.",
                            fix="Replace it with a number.",
                            targets=(target,),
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
                    problem=f"Category '{val}' is spelled like an empty cell.",
                    fix=(
                        "Pick another code. NA, N/A, NULL, None and the other spellings "
                        "pandas reads as empty cannot name a category."
                    ),
                    targets=(target,),
                ))
            elif "," in code:
                self.problems.append(Problem(
                    code=Code.S4,
                    problem=f"Category '{val}' contains a comma.",
                    fix="Pick a code without commas.",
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
                problem=f"More than one {entity_name} row has ({key_str}).",
                fix="Keep one row and remove the others.",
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
            self.loader.discs, [Constants.DISC_ALIAS], "discipline", Sheet.DISCIPLINES
        )

    def _validate_table_row_uniqueness(self) -> None:
        self._validate_unique_rows(
            self.loader.classes,
            [Constants.CLASS_SEM, Constants.CLASS_DISC, Constants.CLASS_NUM],
            "class",
            Sheet.CLASSES
        )
        self._validate_unique_rows(
            self.loader.prefs,
            [Constants.PREF_PROF, Constants.PREF_SEM, Constants.PREF_DISC,
             Constants.PREF_CLASS_NUM],
            "preference",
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
                        f"The class in column '{Constants.CLASS_DISC}' refers to discipline "
                        f"alias '{disc}', which the Disciplines spreadsheet does not define."
                    ),
                    fix="Add the discipline to Disciplines, or correct the alias.",
                    targets=(class_target,),
                ))

            preassigned: Any = row[Constants.CLASS_PREASSIGNED]
            if pd.isna(preassigned) is False and str(preassigned).strip() not in ("0", "0.0", ""):
                if str(preassigned) not in valid_profs:
                    self.problems.append(Problem(
                        code=Code.S6,
                        problem=(
                            f"The class is preassigned to professor '{preassigned}', whom the "
                            f"Professors spreadsheet does not define."
                        ),
                        fix=(
                            "Add the professor to Professors, correct the alias, or clear the "
                            "preassignment."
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
                        f"The preference refers to professor alias '{prof}', which the "
                        f"Professors spreadsheet does not define."
                    ),
                    fix="Add the professor to Professors, or correct the alias.",
                    targets=(pref_target,),
                ))

            if disc not in valid_discs and pd.isna(disc_val) is False:
                self.problems.append(Problem(
                    code=Code.S6,
                    problem=(
                        f"The preference refers to discipline alias '{disc}', which the "
                        f"Disciplines spreadsheet does not define."
                    ),
                    fix="Add the discipline to Disciplines, or correct the alias.",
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
                        f"The preference refers to class number '{pref_class_num}' of "
                        f"discipline '{disc}' in semester {pref_semester}, which the Classes "
                        f"spreadsheet does not offer."
                    ),
                    fix="Offer the class in Classes, or correct the preference.",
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
                        f"The matrix has rows for professor aliases the Professors "
                        f"spreadsheet does not define: {listed}."
                    ),
                    fix="Add the professors to Professors, or remove the rows.",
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
                        f"The matrix has columns for discipline aliases the Disciplines "
                        f"spreadsheet does not define: {listed}."
                    ),
                    fix="Add the disciplines to Disciplines, or remove the columns.",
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
                            f"The cell for professor '{prof_str}' and discipline "
                            f"'{disc_clean}' holds '{val}'."
                        ),
                        fix="Use 1, 0 or an empty cell.",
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
