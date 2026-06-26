import argparse

class Parser:
    def __init__(
            self,
            default_solver_max_time: float,
            default_solver_debug_mode: bool,
            default_max_TO: float,
            default_max_DELTA: float,
            default_max_DR: int,
            default_max_PDS: int,
            loosen_obj1: float,
            loosen_obj2: float,
            loosen_obj3: int,
            ):
        self.default_solver_max_time = default_solver_max_time
        self.default_solver_debug_mode = default_solver_debug_mode
        self.default_max_TO = default_max_TO
        self.default_max_DELTA = default_max_DELTA
        self.default_max_DR = default_max_DR
        self.default_max_PDS = default_max_PDS
        self.loosen_obj1 = loosen_obj1
        self.loosen_obj2 = loosen_obj2
        self.loosen_obj3 = loosen_obj3

    def parse_args(self) -> argparse.Namespace:
        parser = argparse.ArgumentParser(description="TCC Model CLI")
        parser.add_argument(
            "-t", "--max-time",
            type=float,
            default=self.default_solver_max_time,
            help=f"Solver max time in seconds (default: {self.default_solver_max_time})"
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
            "-l1", "--loosen-obj1",
            type=float,
            default=self.loosen_obj1,
            help=f"Loosen factor for objective 1 (default: {self.loosen_obj1})"
        )
        parser.add_argument(
            "-l2", "--loosen-obj2",
            type=float,
            default=self.loosen_obj2,
            help=f"Loosen factor for objective 2 (default: {self.loosen_obj2})"
        )
        parser.add_argument(
            "-l3", "--loosen-obj3",
            type=int,
            default=self.loosen_obj3,
            help=f"Loosen factor for objective 3 (default: {self.loosen_obj3})"
        )
        return parser.parse_args()

