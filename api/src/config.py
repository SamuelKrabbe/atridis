from dataclasses import dataclass


@dataclass(frozen=True)
class SolverDefaults:
    """Single source of truth for solver/data defaults, shared by app.py, main.py, and tests."""
    max_TO: float = 4.0
    max_DELTA: float = 4.0
    max_DR: int = 2
    max_PDS: int = 2
    solver_max_time: float = 70.0
    solver_debug_mode: bool = False
    loosen_obj1: float = 0.99
    loosen_obj2: float = 1.05
    loosen_obj3: int = 2

DEFAULTS = SolverDefaults()
