"""End-to-end tests over the complete datasets in data/tests/

Each directory under data/tests/ is a full input dataset. The directory name
prefix encodes the expectation:
  - "invalid_*" / "malformed_*": must fail loading/building with a
    DataValidationError or other PDTFModelError (V1-V5 structural/logical
    validation).
  - "infeasible_*": passes V1-V5 on purpose -- the violation (a hard
    R3/R4/R5/R6/R7 bound) is only provable by CP-SAT itself, so solve() must
    run before it raises.
  - anything else: must load, build, and (implicitly) be usable without error.
"""
from pathlib import Path

import pytest

from src.config import DEFAULTS, build_solve_settings
from src.data import Data
from src.data.loader import DataLoader
from src.model import PDTFModel
from src.utils.exceptions import PDTFModelError
from src.utils.logger import ExecutionLogger

BASE_DIR: Path = Path(__file__).resolve().parent.parent
TESTS_DIR: Path = BASE_DIR / "data" / "tests"

DATASET_DIRS: list[Path] = sorted(d for d in TESTS_DIR.iterdir() if d.is_dir())


def _load_and_build(test_dir: Path, logger: ExecutionLogger) -> PDTFModel:
    loader = DataLoader.from_csvs(
        data_dir=test_dir,
        default_max_TO=DEFAULTS.max_TO,
        default_max_DELTA=DEFAULTS.max_DELTA,
        default_max_DR=DEFAULTS.max_DR,
        default_max_PDS=DEFAULTS.max_PDS,
        excluded_categories=DEFAULTS.excluded_categories,
    )
    data = Data(loader)
    model = PDTFModel(data, logger)
    model.build()
    return model


@pytest.mark.parametrize("test_dir", DATASET_DIRS, ids=lambda d: d.name)
def test_dataset(test_dir: Path) -> None:
    logger = ExecutionLogger()
    logger.start()

    expect_failure = test_dir.name.startswith(("invalid", "malformed", "infeasible"))

    if not expect_failure:
        _load_and_build(test_dir, logger)
        return

    with pytest.raises(PDTFModelError):
        model = _load_and_build(test_dir, logger)
        # "infeasible_*" datasets are only provably wrong once CP-SAT runs.
        if test_dir.name.startswith("infeasible"):
            model.solve(build_solve_settings(
                max_time_obj1=6.0,
                max_time_obj2=1.5,
                max_time_obj3=6.0,
                max_time_obj4=1.5,
                solver_debug_mode=False,
                relax_obj1=DEFAULTS.relax_obj1,
                relax_obj2=DEFAULTS.relax_obj2,
                relax_obj3=DEFAULTS.relax_obj3,
            ))
