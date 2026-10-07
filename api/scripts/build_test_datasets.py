"""Rebuilds the test datasets derived from data/default

Run as `python -m scripts.build_test_datasets` from api/. Each dataset is
data/default with one change, written to data/tests/<name>/. The name states
the outcome tests/test_datasets.py expects: `infeasible_R4` must pass V1-V5 and
fail on R4 once CP-SAT runs, `malformed_S1_...` must fail with S1.

Every change first checks the value it replaces, so an import that moved the
data stops this script instead of producing a dataset that no longer breaks
what its name says. The invalid_* datasets and
malformed_S6_preference_unknown_class are small hand-written instances, not
derived from data/default, and this script leaves them alone.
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
    """The data row whose second column (the alias) is `alias`"""
    matches: Rows = [row for row in rows[1:] if row[1] == alias]
    if len(matches) != 1:
        raise SystemExit(f"expected one row for {alias}, found {len(matches)}")
    return matches[0]


def replace(row: list[str], index: int, expected: str, new: str) -> None:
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
    """Blanks the discipline of the first class no preference names.

    A class some preference names would also fail S6 once its discipline is
    gone, and the dataset has to fail S3 alone.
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
    # 28 h takes every class PROF45 may teach, three of them FTC, and the
    # repetition cap of 2 leaves 24 h at most: R3 fails through R7.
    "infeasible_R3": set_professor("PROF45", "CH mínima semestre 2", "8", "28"),
    # VOLUNT2 holds 12 h of preassigned classes and has no minimum load.
    "infeasible_R4": set_professor("VOLUNT2", "CH excedente ano máxima", "12", "8"),
    # SUBST1's preassigned classes are 14 h in semester 1 and 16 h in
    # semester 2, and SUBST1 can be given nothing else.
    "infeasible_R5": set_professor("SUBST1", "Desbalanceamento máximo", "2", "0"),
    # PROF40 already holds PDS1 classes 2 and 4; this makes three in
    # semester 1, over the limit of 2.
    "infeasible_R6": move_preassignment("PDS1", "5", "PROF06", "PROF40"),
    # SUBST4 holds four preassigned PROGWEB classes.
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
