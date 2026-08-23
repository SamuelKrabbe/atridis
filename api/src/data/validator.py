from collections import defaultdict
from typing import TYPE_CHECKING, Any, cast

import numpy as np
import pandas as pd

from src.data.constants import Constants
from src.utils.exceptions import DataValidationError

if TYPE_CHECKING:
    from src.data.loader import IDataLoader

class DataValidator:
    """
    Structural and referential checks on the raw sheets, run by DataLoader before any value
    is used. Errors are collected instead of raised one by one, so the user sees every
    problem in a single report (V1-V6, which need derived parameters, live in Data).
    """

    def __init__(self, loader: "IDataLoader") -> None:
        self.loader: IDataLoader = loader
        self.errors: list[str] = []

    def validate_structure(self) -> None:
        """
        Checks the column count of each schema-driven sheet.

        Must run before DataLoader._rename_columns_by_position(), which addresses columns by
        position. Header text is deliberately not checked: a typo or a reworded header is
        harmless, only a missing or extra column is not.
        """
        n_sem: int = len(self.loader.semesters)
        expected: list[tuple[str, pd.DataFrame, int]] = [
            ("Disciplines", self.loader.discs, Constants.DISC_COLUMN_COUNT),
            (
                "Professors", self.loader.profs,
                Constants.PROF_FIXED_COLUMN_COUNT + 2 * n_sem
            ),
            ("Classes", self.loader.classes, Constants.CLASS_COLUMN_COUNT),
            ("Preferences", self.loader.prefs, Constants.PREF_COLUMN_COUNT),
        ]

        sheet_name: str
        df: pd.DataFrame
        expected_count: int
        for sheet_name, df, expected_count in expected:
            actual_count: int = len(df.columns)
            if actual_count != expected_count:
                self.errors.append(
                    f"Schema Validation Failed: The '{sheet_name}' spreadsheet has "
                    f"{actual_count} column(s), expected exactly {expected_count}."
                )

        if self.errors:
            raise DataValidationError(self.errors)

    def validate(self) -> None:
        """Runs every cell, row and cross-sheet check, reporting all failures at once."""

        self._validate_unique_headers(self.loader.eligibility, "Eligibility")

        # Duplicate discipline columns would make the later matrix checks ambiguous, so this
        # one failure stops the run instead of joining the report
        if self.errors:
            raise DataValidationError(self.errors)

        self._validate_data_schema()
        self._validate_table_row_uniqueness()
        self._validate_referential_integrity()
        self._validate_eligibility_matrix()

        if self.errors:
            raise DataValidationError(self.errors)

    def _validate_unique_headers(self, df: pd.DataFrame, sheet_name: str) -> None:
        cleaned_headers: pd.Index = df.columns.astype(str).str.replace(r'\.\d+$', '', regex=True)
        dup_mask: np.ndarray = cleaned_headers.duplicated(keep=False)
        if not dup_mask.any():
            return

        dup_cols: dict[str, list[str]] = defaultdict(list)
        for idx, (clean_name, is_dup) in enumerate(zip(cleaned_headers, dup_mask)):
            if is_dup:
                dup_cols[str(clean_name)].append(str(idx + 1))

        col_name: str
        positions: list[str]
        for col_name, positions in dup_cols.items():
            self.errors.append(
                f"Duplicate column header '{col_name}' found in the '{sheet_name}' "
                f"spreadsheet at column positions: {', '.join(positions)}"
            )

    def _validate_data_schema(self) -> None:
        def is_empty(val: Any) -> bool:
            if pd.isna(val):
                return True
            if str(val).strip() in ("", "nan", "NAN", "NaN"):
                return True
            return False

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

        # (sheet name, frame, columns that must be filled, integer columns, numeric columns)
        schema_rules: list[tuple[str, pd.DataFrame, list[str], list[str], list[str]]] = [
            (
                "Professors",
                self.loader.profs,
                [Constants.PROF_NAME, Constants.PROF_ALIAS],
                [Constants.PROF_MAX_DR]
                + [f"{Constants.PROF_ACTIVE} {sem}" for sem in self.loader.semesters]
                + [f"{Constants.PROF_MIN_TL} {sem}" for sem in self.loader.semesters],
                [Constants.PROF_MAX_TO, Constants.PROF_MAX_DELTA]
            ),
            (
                "Disciplines",
                self.loader.discs,
                [Constants.DISC_NAME, Constants.DISC_ALIAS, Constants.DISC_H],
                [Constants.DISC_H],
                []
            ),
            (
                "Classes",
                self.loader.classes,
                [Constants.CLASS_SEM, Constants.CLASS_DISC, Constants.CLASS_NUM],
                [Constants.CLASS_SEM, Constants.CLASS_NUM],
                []
            ),
            (
                "Preferences",
                self.loader.prefs,
                [Constants.PREF_PROF, Constants.PREF_SEM, Constants.PREF_DISC,
                 Constants.PREF_CLASS_NUM],
                [Constants.PREF_SEM, Constants.PREF_CLASS_NUM, Constants.PREF_VALUE],
                []
            )
        ]

        sheet_name: str
        df: pd.DataFrame
        req_cols: list[str]
        int_cols: list[str]
        float_cols: list[str]
        for sheet_name, df, req_cols, int_cols, float_cols in schema_rules:
            for col in df.columns:
                is_req: bool = col in req_cols
                is_int: bool = col in int_cols
                is_float: bool = col in float_cols

                if not (is_req or is_int or is_float):
                    continue

                idx: int
                val: Any
                for idx, val in enumerate(df[col]):
                    # +2: the CSV header occupies line 1 and pandas indexes from 0, so error
                    # messages point at the line the user sees in the spreadsheet
                    line_num: int = idx + 2

                    if is_empty(val):
                        if is_req:
                            self.errors.append(
                                f"Empty required cell: Missing value in column '{col}' "
                                f"on CSV line {line_num} in the '{sheet_name}' spreadsheet."
                            )
                        continue

                    if is_int and not is_valid_int(val):
                        self.errors.append(
                            f"Invalid data type: Value '{val}' in column '{col}' "
                            f"on CSV line {line_num} in the '{sheet_name}' spreadsheet "
                            "is not a valid integer."
                        )
                    elif is_float and not is_valid_numeric(val):
                        self.errors.append(
                            f"Invalid data type: Value '{val}' in column '{col}' "
                            f"on CSV line {line_num} in the '{sheet_name}' spreadsheet "
                            "is not a valid numeric value."
                        )

    def _validate_unique_rows(
            self,
            df: pd.DataFrame,
            subset: list[str],
            entity_name: str
            ) -> None:
        dup_mask: pd.Series = df.duplicated(subset=subset, keep=False)
        if not dup_mask.any():
            return

        duplicates_df: pd.DataFrame = cast(pd.DataFrame, df[dup_mask])
        key: Any
        group: pd.DataFrame
        for key, group in duplicates_df.groupby(subset, observed=False):
            lines: list[str] = [str(idx + 2) for idx in group.index]
            key_tuple: tuple[Any, ...] = key if isinstance(key, tuple) else (key,)
            key_details: list[str] = [
                f"{col}='EMPTY'" if pd.isna(val) is True else f"{col}='{val}'"
                for col, val in zip(subset, key_tuple)
            ]
            key_str: str = ", ".join(key_details)
            self.errors.append(
                f"Duplicate {entity_name} found with values "
                f"({key_str}) on CSV lines: {', '.join(lines)}"
            )

    def _validate_table_row_uniqueness(self) -> None:
        self._validate_unique_rows(self.loader.profs, [Constants.PROF_ALIAS], "professor")
        self._validate_unique_rows(self.loader.discs, [Constants.DISC_ALIAS], "discipline")
        self._validate_unique_rows(
            self.loader.classes,
            [Constants.CLASS_SEM, Constants.CLASS_DISC, Constants.CLASS_NUM],
            "class"
        )
        self._validate_unique_rows(
            self.loader.prefs,
            [Constants.PREF_PROF, Constants.PREF_SEM, Constants.PREF_DISC,
             Constants.PREF_CLASS_NUM],
            "preference"
        )

    @staticmethod
    def _as_int(val: Any) -> int | None:
        """Reads a cell as an int. None when it is not one, which _validate_data_schema
        already reported."""
        if pd.isna(val):
            return None
        try:
            return int(float(str(val).strip()))
        except ValueError:
            return None

    def _validate_referential_integrity(self) -> None:
        """Checks that aliases used in Classes and Preferences exist in their own sheets."""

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

        # Classes point at a discipline and, optionally, at a preassigned professor
        for line_num, (_, row) in enumerate(self.loader.classes.iterrows(), start=2):
            disc_val: Any = row[Constants.CLASS_DISC]
            disc: str = str(disc_val)

            if disc not in valid_discs and pd.isna(disc_val) is False:
                self.errors.append(
                    f"Referential Integrity Failed: Class in '{Constants.CLASS_DISC}' "
                    f"refers to discipline alias '{disc}' on CSV line {line_num}, "
                    "which is not defined in the Disciplines spreadsheet."
                )

            preassigned: Any = row[Constants.CLASS_PREASSIGNED]
            if pd.isna(preassigned) is False and str(preassigned).strip() not in ("0", "0.0", ""):
                if str(preassigned) not in valid_profs:
                    self.errors.append(
                        f"Referential Integrity Failed: Preassigned professor '{preassigned}' "
                        f"on CSV line {line_num} in Classes does not exist "
                        "in the Professors spreadsheet."
                    )

        # Preferences point at a professor and a discipline
        for line_num, (_, row) in enumerate(self.loader.prefs.iterrows(), start=2):
            prof_val: Any = row[Constants.PREF_PROF]
            prof: str = str(prof_val)

            disc_val = row[Constants.PREF_DISC]
            disc = str(disc_val)

            if prof not in valid_profs and pd.isna(prof_val) is False:
                self.errors.append(
                    f"Referential Integrity Failed: Preference refers to non-existent "
                    f"professor alias '{prof}' on CSV line {line_num}."
                )

            if disc not in valid_discs and pd.isna(disc_val) is False:
                self.errors.append(
                    f"Referential Integrity Failed: Preference refers to non-existent "
                    f"discipline alias '{disc}' on CSV line {line_num}."
                )
                continue

            # Unmatched here means no class id in Data, which would drop the row unreported
            pref_semester: int | None = self._as_int(row[Constants.PREF_SEM])
            pref_class_num: int | None = self._as_int(row[Constants.PREF_CLASS_NUM])
            if (
                pref_semester is not None
                and pref_class_num is not None
                and (pref_semester, disc, pref_class_num) not in valid_classes
            ):
                self.errors.append(
                    f"Referential Integrity Failed: Preference on CSV line {line_num} refers "
                    f"to class number '{pref_class_num}' of discipline '{disc}' in semester "
                    f"{pref_semester}, which is not offered in the Classes spreadsheet."
                )

    def _validate_eligibility_matrix(self) -> None:
        df: pd.DataFrame = self.loader.eligibility

        # The matrix is indexed by professor alias and its columns are discipline aliases,
        # so both axes are data and are validated as such
        df_reset: pd.DataFrame = df.reset_index()
        index_col: str = str(df_reset.columns[0])
        self._validate_unique_rows(
            df_reset,
            subset=[index_col],
            entity_name="professor alias in eligibility row headers"
        )

        valid_profs: set[str] = set(self.loader.profs[Constants.PROF_ALIAS].dropna().astype(str))
        valid_discs: set[str] = set(self.loader.discs[Constants.DISC_ALIAS].dropna().astype(str))

        # Skip when an axis has duplicates: the check above already reported that, and the
        # set difference would produce misleading extra errors
        if df.index.is_unique:
            invalid_profs: set[str] = set(df.index.astype(str)) - valid_profs
            if invalid_profs:
                self.errors.append(
                    f"Referential Integrity Failed: Eligibility rows contain professor "
                    f"aliases not defined in the Professors sheet: "
                    f"{', '.join(sorted(map(str, invalid_profs)))}"
                )

        if df.columns.is_unique:
            cleaned_columns: pd.Index = df.columns.astype(str).str.replace(
                r'\.\d+$', '', regex=True
            )
            invalid_discs: set[str] = set(cleaned_columns) - valid_discs
            if invalid_discs:
                self.errors.append(
                    f"Referential Integrity Failed: Eligibility columns contain discipline "
                    f"aliases not defined in the Disciplines sheet: "
                    f"{', '.join(sorted(map(str, invalid_discs)))}"
                )

        # Cells must be blank, 0 or 1. E_pd is used directly as the fallback W_cp weight, so
        # an unnoticed 5 here would quietly outrank a stated preference
        valid_values: set[Any] = {0, 1, 0.0, 1.0, '0', '1'}

        col: Any
        for col in df.columns:
            col_str: str = str(col)
            series_dict: dict[Any, Any] = df[col].to_dict()

            prof_alias: Any
            val: Any
            for prof_alias, val in series_dict.items():
                if pd.isna(val) is True or str(val).strip() == "":
                    continue

                if val not in valid_values:
                    prof_str: str = str(prof_alias)
                    disc_clean: str = col_str.split('.')[0] if '.' in col_str else col_str

                    self.errors.append(
                        f"Value Error: Non-binary value '{val}' found in eligibility matrix "
                        f"for Professor '{prof_str}' and Discipline '{disc_clean}'."
                    )
