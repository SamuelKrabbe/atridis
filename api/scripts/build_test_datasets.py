"""Reconstrói os conjuntos de teste derivados de data/default.

Rode `python -m scripts.build_test_datasets` a partir de api/. Cada conjunto é
data/default com uma alteração, gravado em data/tests/<name>/; o nome diz a
falha que tests/test_datasets.py espera.

Cada alteração confere o valor antigo antes de trocá-lo: se uma importação
mudou os dados, o script para em vez de gerar um conjunto que já não falha
como o nome diz. Os invalid_* e malformed_S6_preference_unknown_class são
escritos à mão; o script não os toca.
"""
import csv
import io
import shutil
from collections.abc import Callable
from pathlib import Path

API_DIR: Path = Path(__file__).resolve().parent.parent
SOURCE_DIR: Path = API_DIR / "data" / "default"
TESTS_DIR: Path = API_DIR / "data" / "tests"
SOURCE_PREFIX: str = "Input data 2026 Anonimizado - "
SHEETS: tuple[str, ...] = ("professors", "disciplines", "classes", "preferences", "eligibility")

Rows = list[list[str]]
Sheets = dict[str, Rows]


def read_sheets() -> Sheets:
    sheets: Sheets = {}
    for sheet in SHEETS:
        text: str = (SOURCE_DIR / f"{SOURCE_PREFIX}{sheet}.csv").read_text(encoding="utf-8")
        sheets[sheet] = list(csv.reader(io.StringIO(text)))
    return sheets


def write_sheets(name: str, sheets: Sheets) -> None:
    target: Path = TESTS_DIR / name
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    for sheet, rows in sheets.items():
        with (target / f"{sheet}.csv").open("w", encoding="utf-8", newline="") as handle:
            csv.writer(handle, lineterminator="\n").writerows(rows)


def column(rows: Rows, header: str) -> int:
    return rows[0].index(header)


def row_of(rows: Rows, alias: str) -> list[str]:
    """Retorna a linha de dados cujo alias (segunda coluna) é `alias`."""
    matches: Rows = [row for row in rows[1:] if row[1] == alias]
    if len(matches) != 1:
        raise SystemExit(f"expected one row for {alias}, found {len(matches)}")
    return matches[0]


def replace(row: list[str], index: int, expected: str, new: str) -> None:
    """Troca `row[index]` por `new`; para se o valor atual não é `expected`."""
    if row[index] != expected:
        raise SystemExit(
            f"{row[1]}: expected {expected!r} in column {index}, found {row[index]!r}. "
            "data/default changed; choose this dataset's change again."
        )
    row[index] = new


def set_professor(alias: str, header: str, expected: str, new: str) -> Callable[[Sheets], None]:
    def change(sheets: Sheets) -> None:
        rows: Rows = sheets["professors"]
        replace(row_of(rows, alias), column(rows, header), expected, new)
    return change


def move_preassignment(
    disc: str, number: str, expected: str, new: str
) -> Callable[[Sheets], None]:
    def change(sheets: Sheets) -> None:
        rows: Rows = sheets["classes"]
        matches: Rows = [
            row for row in rows[1:]
            if row[column(rows, "Disciplina")] == disc and row[column(rows, "Turma")] == number
        ]
        if len(matches) != 1:
            raise SystemExit(f"expected one class {disc} {number}, found {len(matches)}")
        replace(matches[0], column(rows, "Professor pré-atribuído"), expected, new)
    return change


def duplicate_column(sheet: str, header: str) -> Callable[[Sheets], None]:
    def change(sheets: Sheets) -> None:
        index: int = column(sheets[sheet], header)
        for row in sheets[sheet]:
            row.insert(index + 1, row[index])
    return change


def duplicate_first_row(sheet: str) -> Callable[[Sheets], None]:
    def change(sheets: Sheets) -> None:
        rows: Rows = sheets[sheet]
        rows.insert(2, list(rows[1]))
    return change


def blank_discipline_of_an_unreferenced_class(sheets: Sheets) -> None:
    """Esvazia a disciplina da primeira turma que nenhuma preferência cita.

    Se uma preferência citasse a turma, o conjunto falharia também em S6, e
    ele deve falhar só em S3.
    """
    classes: Rows = sheets["classes"]
    named: set[tuple[str, str, str]] = {
        (row[1], row[2], row[3]) for row in sheets["preferences"][1:]
    }
    disc: int = column(classes, "Disciplina")
    for row in classes[1:]:
        if (row[0], row[disc], row[column(classes, "Turma")]) not in named:
            row[disc] = ""
            return
    raise SystemExit("every class is named by some preference")


def text_in_first_hours_cell(sheets: Sheets) -> None:
    rows: Rows = sheets["disciplines"]
    replace(rows[1], column(rows, "CH"), "4", "quatro")


DATASETS: dict[str, Callable[[Sheets], None]] = {
    # 28 h exige toda turma que PROF45 pode lecionar, três delas FTC, mas o
    # limite de repetição 2 deixa no máximo 24 h: R3 falha por causa de R7.
    "infeasible_R3": set_professor("PROF45", "CH mínima semestre 2", "8", "28"),
    # VOLUNT2 tem 12 h de turmas pré-atribuídas e carga mínima zero.
    "infeasible_R4": set_professor("VOLUNT2", "CH excedente ano máxima", "12", "8"),
    # As turmas pré-atribuídas de SUBST1 somam 14 h no semestre 1 e 16 h no 2,
    # e SUBST1 não pode receber mais nada.
    "infeasible_R5": set_professor("SUBST1", "Desbalanceamento máximo", "2", "0"),
    # PROF40 já tem as turmas 2 e 4 de PDS1; isso faz três no semestre 1, acima
    # do limite de 2.
    "infeasible_R6": move_preassignment("PDS1", "5", "PROF06", "PROF40"),
    # SUBST4 tem quatro turmas de PROGWEB pré-atribuídas.
    "infeasible_R7": set_professor("SUBST4", "Repetição ano máxima", "4", "3"),
    "malformed_S1_duplicate_column": duplicate_column("classes", "Disciplina"),
    "malformed_S3_empty_required_cell": blank_discipline_of_an_unreferenced_class,
    "malformed_S4_invalid_data_type": text_in_first_hours_cell,
    "malformed_S5_duplicate_professor": duplicate_first_row("professors"),
    "malformed_S5_duplicate_eligibility_row": duplicate_first_row("eligibility"),
}


def main() -> None:
    for name, change in DATASETS.items():
        sheets: Sheets = read_sheets()
        change(sheets)
        write_sheets(name, sheets)
        print(f"wrote data/tests/{name}")


if __name__ == "__main__":
    main()
