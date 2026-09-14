"""Command-line front end for the CLI solve in main.py"""
import argparse
from collections.abc import Sequence
from pathlib import Path

from src.config import SolverDefaults


class Parser:
    """Builds the CLI argument parser over a set of defaults.

    Every flag but -i falls back to the matching SolverDefaults field, so the
    CLI and the API run the solver with the same values unless told otherwise.
    """

    def __init__(self, defaults: SolverDefaults, input_dir: Path):
        self.default_input_dir = input_dir
        self.default_max_time_obj1 = defaults.max_time_obj1
        self.default_max_time_obj2 = defaults.max_time_obj2
        self.default_max_time_obj3 = defaults.max_time_obj3
        self.default_max_time_obj4 = defaults.max_time_obj4
        self.default_solver_debug_mode = defaults.solver_debug_mode
        self.default_no_time_limit = defaults.no_time_limit
        self.default_max_TO = defaults.max_TO
        self.default_max_DELTA = defaults.max_DELTA
        self.default_max_DR = defaults.max_DR
        self.default_max_PDS = defaults.max_PDS
        self.relax_obj1 = defaults.relax_obj1
        self.relax_obj2 = defaults.relax_obj2
        self.relax_obj3 = defaults.relax_obj3
        self.default_excluded_categories = defaults.excluded_categories

    def parse_args(self, argv: Sequence[str] | None = None) -> argparse.Namespace:
        """Parses the command line.

        Args:
            argv: Arguments to parse, without the program name. None reads
                sys.argv.

        Returns:
            The parsed arguments. Attribute names follow argparse's own
            conversion of the long flags, so `--max-TO` arrives as `max_TO`.

        Raises:
            SystemExit: The input directory does not exist, reported as a
                usage error.
        """
        parser = argparse.ArgumentParser(description="TCC Model CLI")
        parser.add_argument(
            "-i", "--input-dir",
            type=Path,
            default=self.default_input_dir,
            help=f"Directory holding the input CSVs (default: {self.default_input_dir})"
        )
        parser.add_argument(
            "-e", "--exclude-categories",
            nargs="*",
            default=list(self.default_excluded_categories),
            metavar="CATEGORY",
            help=f"Professor categories left out of the objectives; the bare flag "
                 f"excludes none (default: {' '.join(self.default_excluded_categories)})"
        )
        parser.add_argument(
            "-t1", "--max-time-obj1",
            type=float,
            default=self.default_max_time_obj1,
            help=f"Max time for objective 1 in seconds "
                 f"(default: {self.default_max_time_obj1})"
        )
        parser.add_argument(
            "-t2", "--max-time-obj2",
            type=float,
            default=self.default_max_time_obj2,
            help=f"Max time for objective 2 in seconds "
                 f"(default: {self.default_max_time_obj2})"
        )
        parser.add_argument(
            "-t3", "--max-time-obj3",
            type=float,
            default=self.default_max_time_obj3,
            help=f"Max time for objective 3 in seconds "
                 f"(default: {self.default_max_time_obj3})"
        )
        parser.add_argument(
            "-t4", "--max-time-obj4",
            type=float,
            default=self.default_max_time_obj4,
            help=f"Max time for objective 4 in seconds "
                 f"(default: {self.default_max_time_obj4})"
        )
        parser.add_argument(
            "-nt", "--no-time-limit",
            action="store_true",
            default=self.default_no_time_limit,
            help=f"Run every objective to optimality, ignoring the -t flags "
                 f"(default: {self.default_no_time_limit})"
        )
        parser.add_argument(
            "-d", "--debug-mode",
            action="store_true",
            default=self.default_solver_debug_mode,
            help=f"Enable solver's debug logs (default: {self.default_solver_debug_mode})"
        )
        parser.add_argument(
            "-TO", "--max-TO",
            type=float,
            default=self.default_max_TO,
            help=f"Default max annual teaching overload (default: {self.default_max_TO})"
        )
        parser.add_argument(
            "-D", "--max-DELTA",
            type=float,
            default=self.default_max_DELTA,
            help=f"Default max imbalance (default: {self.default_max_DELTA})"
        )
        parser.add_argument(
            "-DR", "--max-DR",
            type=int,
            default=self.default_max_DR,
            help=f"Default max annual discipline repetition (default: {self.default_max_DR})"
        )
        parser.add_argument(
            "-PDS", "--max-PDS",
            type=int,
            default=self.default_max_PDS,
            help=f"Default max repetition of PDS per semester (default: {self.default_max_PDS})"
        )
        parser.add_argument(
            "-r1", "--relax-obj1",
            type=float,
            default=self.relax_obj1,
            help=f"Relaxation factor for objective 1 (default: {self.relax_obj1})"
        )
        parser.add_argument(
            "-r2", "--relax-obj2",
            type=float,
            default=self.relax_obj2,
            help=f"Relaxation factor for objective 2 (default: {self.relax_obj2})"
        )
        parser.add_argument(
            "-r3", "--relax-obj3",
            type=int,
            default=self.relax_obj3,
            help=f"Relaxation factor for objective 3 (default: {self.relax_obj3})"
        )
        args: argparse.Namespace = parser.parse_args(argv)
        # Checked here so a typo in the path reads as a usage error, not as a
        # missing professors sheet
        if not args.input_dir.is_dir():
            parser.error(f"input directory not found: {args.input_dir}")
        return args
