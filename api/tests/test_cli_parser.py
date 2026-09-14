"""Tests for the CLI flags that choose a run's input and excluded categories"""
from pathlib import Path

import pytest

from src.config import DEFAULTS
from src.utils.parser import Parser


def test_the_input_dir_defaults_to_the_one_given(tmp_path: Path) -> None:
    assert Parser(DEFAULTS, tmp_path).parse_args([]).input_dir == tmp_path


def test_the_input_dir_can_be_chosen(tmp_path: Path) -> None:
    chosen: Path = tmp_path / "other"
    chosen.mkdir()

    assert Parser(DEFAULTS, tmp_path).parse_args(["-i", str(chosen)]).input_dir == chosen


def test_a_missing_input_dir_stops_before_anything_loads(tmp_path: Path) -> None:
    with pytest.raises(SystemExit):
        Parser(DEFAULTS, tmp_path).parse_args(["-i", str(tmp_path / "missing")])


def test_the_excluded_categories_default_to_the_solver_default(tmp_path: Path) -> None:
    args = Parser(DEFAULTS, tmp_path).parse_args([])

    assert args.exclude_categories == list(DEFAULTS.excluded_categories)


def test_a_bare_exclude_flag_leaves_every_category_in(tmp_path: Path) -> None:
    assert Parser(DEFAULTS, tmp_path).parse_args(["-e"]).exclude_categories == []
