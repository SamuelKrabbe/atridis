"""Solver and data defaults shared by app.py, main.py and the tests."""
from dataclasses import dataclass


@dataclass(frozen=True)
class SolverDefaults:
    """Single source of truth for the solver and data defaults."""
    max_TO: float = 4.0
    max_DELTA: float = 4.0
    max_DR: int = 2
    max_PDS: int = 2
    # Seconds per stage. The balance objectives are cheap searches, so they get
    # a tenth each of what the global ones take
    max_time_obj1: float = 28.0
    max_time_obj2: float = 7.0
    max_time_obj3: float = 28.0
    max_time_obj4: float = 7.0
    solver_debug_mode: bool = False
    relax_obj1: float = 0.99
    # Objective 2 maximizes W_min: a fraction like objective 1's, not a
    # >1 multiplier
    relax_obj2: float = 0.95
    relax_obj3: int = 2

DEFAULTS = SolverDefaults()
