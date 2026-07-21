"""
Fixture-based validation tests, migrated from the former run_tests.py.

Each directory under data/tests/ is a full input dataset. The directory name prefix
encodes the expectation:
  - "invalid_*" / "malformed_*": must fail loading/building with a DataValidationError
    or other TCCModelError (V1-V6 structural/logical validation).
  - "infeasible_*": passes V1-V6 on purpose -- the violation (a hard R3/R4/R5/R9/R10
    bound) is only provable by CP-SAT itself, so solve() must run before it raises.
  - anything else: must load, build, and (implicitly) be usable without error.
"""
from pathlib import Path

import pytest

from src.config import DEFAULTS
from src.data import Data
from src.data.loader import DataLoader
from src.model import TCCModel
from src.utils.exceptions import TCCModelError
from src.utils.logger import ExecutionLogger

BASE_DIR: Path = Path(__file__).resolve().parent.parent
TESTS_DIR: Path = BASE_DIR / "data" / "tests"

FIXTURE_DIRS: list[Path] = sorted(d for d in TESTS_DIR.iterdir() if d.is_dir())


def _load_and_build(test_dir: Path, logger: ExecutionLogger) -> TCCModel:
    loader = DataLoader.from_csvs(
        data_dir=test_dir,
        default_max_TO=DEFAULTS.max_TO,
        default_max_DELTA=DEFAULTS.max_DELTA,
        default_max_DR=DEFAULTS.max_DR,
        default_max_PDS=DEFAULTS.max_PDS,
    )
    data = Data(loader)
    model = TCCModel(data, logger)
    model.build()
    return model


@pytest.mark.parametrize("test_dir", FIXTURE_DIRS, ids=lambda d: d.name)
def test_fixture(test_dir: Path) -> None:
    logger = ExecutionLogger()
    logger.start()

    expect_failure = test_dir.name.startswith(("invalid", "malformed", "infeasible"))

    if not expect_failure:
        _load_and_build(test_dir, logger)
        return

    with pytest.raises(TCCModelError):
        model = _load_and_build(test_dir, logger)
        # "infeasible_*" fixtures are only provably wrong once CP-SAT runs.
        if test_dir.name.startswith("infeasible"):
            model.solve(
                solver_max_time=15.0,
                solver_debug_mode=False,
                loosen_obj1=DEFAULTS.loosen_obj1,
                loosen_obj2=DEFAULTS.loosen_obj2,
                loosen_obj3=DEFAULTS.loosen_obj3,
            )
