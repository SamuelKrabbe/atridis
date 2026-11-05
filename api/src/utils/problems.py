"""Formato único de todo problema mostrado ao usuário.

A localização no texto vem de `targets`, para que a mensagem nunca aponte
uma linha diferente da que o salto abre.
"""
from dataclasses import dataclass
from enum import Enum, StrEnum, auto


class Sheet(StrEnum):
    """Os valores são ids de aba da UI; o salto até o erro depende deles."""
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
    """Natureza de um código de regra.

    INPUT: entrada editável, então todo problema traz a correção.
    AUDIT: achado sobre uma solução pronta, sem edição única que o corrija.
    """
    INPUT = auto()
    AUDIT = auto()

class Code(StrEnum):
    """Ids de regra, estáveis entre versões e citados em docs/validation.md.

    S1-S9  as planilhas de entrada   A1-A3  solução ilegível ou não avaliável
    V1-V5  os parâmetros derivados   PRE    solução que viola pré-atribuição
    R1-R7  um limite rígido          GEN    falha sem regra por trás
                                     FIX    turma fixada no editor de solução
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
        """INPUT ou AUDIT."""
        return Family.AUDIT if self in _AUDIT_CODES else Family.INPUT

_AUDIT_CODES: frozenset[Code] = frozenset(
    {Code.A1, Code.A2, Code.A3, Code.GEN, Code.PRE, Code.FIX, Code.R1, Code.R2, Code.R3,
     Code.R4, Code.R5, Code.R6, Code.R7}
)

@dataclass(frozen=True)
class ErrorTarget:
    """Uma linha, uma célula ou uma planilha inteira.

    Linhas contam como o usuário vê: o cabeçalho é a linha 1. A UI acha uma
    célula de elegibilidade pelos aliases, não pelo índice, porque o CSV não
    precisa seguir a ordem de Professores e Disciplinas.

    Attributes:
        line: Linha do CSV; None aponta a planilha inteira.
        row_key: Alias do professor; obrigatório em linha de elegibilidade.
        col_key: Alias da disciplina; obrigatório quando há `column`.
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
    """Um erro na entrada ou em uma solução enviada."""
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
        """Trecho de localização; vazio se não há alvos."""
        return _describe(self.targets)

    @property
    def message(self) -> str:
        """O problema em uma linha, para a CLI e a área de transferência."""
        parts: list[str] = [f"[{self.code.value:<3}]", self.problem, self.where, self.fix or ""]
        return " ".join(part for part in parts if part)


def _group_by_sheet(targets: tuple[ErrorTarget, ...]) -> dict[Sheet, list[ErrorTarget]]:
    grouped: dict[Sheet, list[ErrorTarget]] = {}
    for target in targets:
        grouped.setdefault(target.sheet, []).append(target)
    return grouped

def _describe_lines(targets: list[ErrorTarget]) -> str:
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
    """Ex.: "Em 'Turmas', linhas 4, 7 do CSV."; vazio se não há alvos."""
    if not targets:
        return ""

    grouped: dict[Sheet, list[ErrorTarget]] = _group_by_sheet(targets)

    # Só planilhas inteiras: basta listar os nomes.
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
