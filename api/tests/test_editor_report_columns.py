"""Nomes de relatório que o editor de soluções lê, conferidos no Reporter.

A verificação de consistência do editor (ui/src/utils/edit/consistency.ts)
busca seus valores nos relatórios pelo cabeçalho e nome de linha exatos,
listados em reportColumns.json. Renomear de um lado só não quebra nenhum
build: o editor apenas marcaria todo professor como ausente do relatório.
"""
import json
from pathlib import Path

from src.model import SolutionReporter
from tests.test_professor_report import solved_model

EDITOR_COLUMNS = (
    Path(__file__).resolve().parents[2] / "ui" / "src" / "utils" / "edit" / "reportColumns.json"
)


def test_the_reports_carry_every_name_the_editor_reads() -> None:
    expected = json.loads(EDITOR_COLUMNS.read_text(encoding="utf-8"))
    reporter = SolutionReporter(solved_model())

    columns: set[str] = set(reporter.get_profs_results_df().columns)
    rows: set[str] = set(reporter.get_global_result_metrics_df()["Métrica"])

    assert set(expected["professorColumns"].values()) <= columns
    assert set(expected["objectiveRows"]) <= rows
