"""The one shape every user-facing problem takes

Prose is derived from `targets`, so a message and the row it points at cannot
drift apart.
"""
from dataclasses import dataclass
from enum import Enum, StrEnum, auto


class Sheet(StrEnum):
    """Values are the UI tab ids, which route a jump."""
    PROFESSORS = "professors"
    DISCIPLINES = "disciplines"
    CLASSES = "classes"
    PREFERENCES = "preferences"
    ELIGIBILITY = "eligibility"

SHEET_LABELS: dict[Sheet, str] = {
    Sheet.PROFESSORS: "Professores",
    Sheet.DISCIPLINES: "Disciplinas",
    Sheet.CLASSES: "Turmas",
    Sheet.PREFERENCES: "Preferências",
    Sheet.ELIGIBILITY: "Elegibilidade",
}

class Family(Enum):
    """What a code is about

    INPUT: data the user can edit, so each names the edit. AUDIT: a finding
    about a finished solution, where no single edit would fix it.
    """
    INPUT = auto()
    AUDIT = auto()

class Code(StrEnum):
    """Rule ids, stable across releases and quoted in docs/validation.md

    S1-S9  the input sheets         A1-A3  an unreadable or unscorable solution
    V1-V5  the derived parameters   PRE    a solution breaking a preassignment
    R*     a hard bound R1-R7      GEN    a failure with no rule behind it
                                    FIX    a class pinned in the solution editor
    """
    S1 = "S1"
    S2 = "S2"
    S3 = "S3"
    S4 = "S4"
    S5 = "S5"
    S6 = "S6"
    S7 = "S7"
    S8 = "S8"
    S9 = "S9"
    A1 = "A1"
    A2 = "A2"
    A3 = "A3"
    GEN = "GEN"
    V1 = "V1"
    V2 = "V2"
    V3 = "V3"
    V4 = "V4"
    V5 = "V5"
    R1 = "R1"
    R2 = "R2"
    R3 = "R3"
    R4 = "R4"
    R5 = "R5"
    R6 = "R6"
    R7 = "R7"
    PRE = "PRE"
    FIX = "FIX"

    @property
    def family(self) -> Family:
        """Whether the code is about editable input or an audited solution"""
        return Family.AUDIT if self in _AUDIT_CODES else Family.INPUT

_AUDIT_CODES: frozenset[Code] = frozenset(
    {Code.A1, Code.A2, Code.A3, Code.GEN, Code.PRE, Code.FIX, Code.R1, Code.R2, Code.R3,
     Code.R4, Code.R5, Code.R6, Code.R7}
)

@dataclass(frozen=True)
class ErrorTarget:
    """A row, a cell, or a whole sheet

    Lines are as the user sees them, so the header is line 1.

    The UI matches an eligibility cell by alias, not by index: its grid follows
    the Professors and Disciplines lists, whose order the eligibility CSV need
    not share.

    Attributes:
        sheet: Which input sheet the target is in
        line: CSV line, or None for a whole sheet
        column: CSV column, for a cell
        row_key: Professor alias, required for an eligibility row
        col_key: Discipline alias, for an eligibility column
    """
    sheet: Sheet
    line: int | None = None
    column: int | None = None
    row_key: str | None = None
    col_key: str | None = None

    def __post_init__(self) -> None:
        if self.column is not None and not self.col_key:
            raise ValueError("a target naming a column must carry its col_key alias")
        if (
            self.sheet is Sheet.ELIGIBILITY
            and self.line is not None
            and self.line > 1
            and not self.row_key
        ):
            raise ValueError("an eligibility target naming a data row must carry its row_key")

@dataclass(frozen=True)
class Problem:
    """One thing wrong with the input or with an uploaded solution"""
    code: Code
    problem: str
    fix: str | None = None
    targets: tuple[ErrorTarget, ...] = ()

    def __post_init__(self) -> None:
        if not self.problem.strip():
            raise ValueError(f"{self.code} states no problem")
        if self.code.family is Family.INPUT and not (self.fix or "").strip():
            raise ValueError(
                f"{self.code} describes input the user can edit, so it must name a fix"
            )

    @property
    def where(self) -> str:
        """The location clause, empty when the problem has no targets"""
        return _describe(self.targets)

    @property
    def message(self) -> str:
        """The whole problem as one line, for the CLI and the clipboard"""
        parts: list[str] = [f"[{self.code.value:<3}]", self.problem, self.where, self.fix or ""]
        return " ".join(part for part in parts if part)


def _group_by_sheet(targets: tuple[ErrorTarget, ...]) -> dict[Sheet, list[ErrorTarget]]:
    grouped: dict[Sheet, list[ErrorTarget]] = {}
    for target in targets:
        grouped.setdefault(target.sheet, []).append(target)
    return grouped

def _describe_lines(targets: list[ErrorTarget]) -> str:
    """The line and column part of one sheet's clause

    Empty when no target names a row
    """
    by_line: dict[int, list[int]] = {}
    for target in targets:
        if target.line is None:
            continue
        columns: list[int] = by_line.setdefault(target.line, [])
        if target.column is not None:
            columns.append(target.column)

    if not by_line:
        return ""

    if not any(by_line.values()):
        if len(by_line) == 1:
            return f"linha {next(iter(by_line))} do CSV"
        return f"linhas {', '.join(str(line) for line in by_line)} do CSV"

    parts: list[str] = []
    for line, columns in by_line.items():
        part: str = f"linha {line} do CSV"
        if len(columns) == 1:
            part += f", coluna {columns[0]}"
        elif columns:
            part += f", colunas {', '.join(str(column) for column in columns)}"
        parts.append(part)
    return "; ".join(parts)

def _describe(targets: tuple[ErrorTarget, ...]) -> str:
    """Renders targets as the location clause of a message.

    Args:
        targets: Where the problem is, in no particular order

    Returns:
        A sentence like "Em 'Turmas', linhas 4, 7 do CSV." Empty when there
        are no targets, so the caller can leave the location out entirely.
    """
    if not targets:
        return ""

    grouped: dict[Sheet, list[ErrorTarget]] = _group_by_sheet(targets)

    # Sheets as a whole read as a list, not as a series of locations.
    if all(target.line is None for target in targets):
        names: list[str] = [f"'{SHEET_LABELS[sheet]}'" for sheet in grouped]
        joined: str = names[0] if len(names) == 1 else f"{', '.join(names[:-1])} e {names[-1]}"
        return f"Em {joined}."

    clauses: list[str] = []
    for sheet, sheet_targets in grouped.items():
        label: str = f"'{SHEET_LABELS[sheet]}'"
        lines: str = _describe_lines(sheet_targets)
        clauses.append(f"{label}, {lines}" if lines else label)
    return f"Em {'; '.join(clauses)}."
