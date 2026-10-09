"""The UI's defaults against the API's

The UI cannot import config.py, so ui/src/defaults.json repeats its values.
A drift would make the same run differ between the CLI and the UI.
"""
import json
from pathlib import Path

from src.config import DEFAULTS

UI_DEFAULTS = Path(__file__).resolve().parents[2] / "ui" / "src" / "defaults.json"


def test_ui_defaults_match_the_api() -> None:
    ui = json.loads(UI_DEFAULTS.read_text(encoding="utf-8"))

    assert ui["maxTeachingOverload"] == DEFAULTS.max_TO
    assert ui["maxImbalance"] == DEFAULTS.max_DELTA
    assert ui["maxDisciplineRepetition"] == DEFAULTS.max_DR
    assert ui["maxPdsRepetition"] == DEFAULTS.max_PDS
    assert ui["stageTimes"] == [
        DEFAULTS.max_time_obj1, DEFAULTS.max_time_obj2,
        DEFAULTS.max_time_obj3, DEFAULTS.max_time_obj4,
    ]
    assert ui["relaxation"] == [
        DEFAULTS.relax_obj1, DEFAULTS.relax_obj2, DEFAULTS.relax_obj3,
    ]
    assert ui["noTimeLimit"] == DEFAULTS.no_time_limit
    excluded = {c["code"] for c in ui["categories"] if c["excludedByDefault"]}
    assert excluded == set(DEFAULTS.excluded_categories)
