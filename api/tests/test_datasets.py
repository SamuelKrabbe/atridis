"""Testes de ponta a ponta sobre os conjuntos de data/tests/.

O nome do diretório diz o desfecho esperado, `<kind>_<code>[_detail]`:
  - "invalid_*" / "malformed_*": carregar ou montar levanta
    DataValidationError com esse código e nenhum outro, para que um conjunto
    que quebre outra regra também reprove.
  - "infeasible_*": passa em V1-V5 de propósito; só o CP-SAT prova a
    violação, então solve() levanta ModelInfeasibleError citando o código
    (entre outros, se o conflito envolver mais regras).
  - qualquer outro: carrega e monta sem erro.

Os conjuntos derivam de data/default (scripts/build_test_datasets.py), por
isso data/default também é testado: uma falha nele reprovaria todos os
derivados pelo motivo errado.
"""
from pathlib import Path

import pytest

from src.config import DEFAULTS, build_solve_settings
from src.data import Data
from src.data.loader import DataLoader
from src.model import PDTFModel
from src.utils.exceptions import DataValidationError, ModelInfeasibleError
from src.utils.logger import ExecutionLogger

BASE_DIR: Path = Path(__file__).resolve().parent.parent
TESTS_DIR: Path = BASE_DIR / "data" / "tests"
DEFAULT_DIR: Path = BASE_DIR / "data" / "default"

DATASET_DIRS: list[Path] = sorted(d for d in TESTS_DIR.iterdir() if d.is_dir())


def _load_and_build(test_dir: Path) -> PDTFModel:
    loader = DataLoader.from_csvs(
        data_dir=test_dir,
        default_max_TO=DEFAULTS.max_TO,
        default_max_DELTA=DEFAULTS.max_DELTA,
        default_max_DR=DEFAULTS.max_DR,
        default_max_PDS=DEFAULTS.max_PDS,
        excluded_categories=DEFAULTS.excluded_categories,
    )
    logger = ExecutionLogger()
    logger.start()
    model = PDTFModel(Data(loader), logger)
    model.build()
    return model


def test_the_default_data_builds() -> None:
    _load_and_build(DEFAULT_DIR)


@pytest.mark.parametrize("test_dir", DATASET_DIRS, ids=lambda d: d.name)
def test_dataset(test_dir: Path) -> None:
    kind, _, rest = test_dir.name.partition("_")
    code: str = rest.split("_")[0]

    if kind in ("invalid", "malformed"):
        with pytest.raises(DataValidationError) as invalid:
            _load_and_build(test_dir)
        assert {p.code.name for p in invalid.value.problems} == {code}
        return

    model = _load_and_build(test_dir)
    if kind != "infeasible":
        return

    with pytest.raises(ModelInfeasibleError) as infeasible:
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
    assert code in {p.code.name for p in infeasible.value.problems}
