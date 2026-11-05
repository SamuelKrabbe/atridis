"""The report names the solution editor reads, against the Reporter's

The editor's consistency check (ui/src/utils/edit/consistency.ts) finds its
figures in the reports by exact header and row name, listed in
reportColumns.json. A rename on one side alone would not fail any build: the
editor would flag every professor as absent from the report instead.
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
