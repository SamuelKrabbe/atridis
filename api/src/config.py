"""Solver and data defaults shared by app.py, main.py and the tests"""
from dataclasses import dataclass


@dataclass(frozen=True)
class StageSettings:
    """Run-time controls for one lexicographic stage

    Attributes:
        budget: Seconds this stage may spend. Whatever it does not use passes
            to the stages after it, so a run is bounded by the sum of the
            budgets rather than by each one.
        relaxation: How far the stages after it may move this stage's result.
            Stages 1 and 2 maximize, so it is the fraction of the optimum the
            later stages must still reach; stage 3 minimizes, so it is absolute
            slack in disciplines. Ignored on the last stage, which has none
            after it.
    """

    budget: float
    relaxation: float = 0.0


@dataclass(frozen=True)
class SolveSettings:
    """Everything one run of PDTFModel.solve() is steered by

    Attributes:
        stages: One entry per lexicographic stage, in run order
        debug: Enables CP-SAT's own search log
        no_time_limit: Lets every stage run until it proves optimality. The
            per-stage budgets are ignored, and skip and abort become the only
            way to end a stage early.
    """

    stages: tuple[StageSettings, ...]
    debug: bool = False
    no_time_limit: bool = False

    @property
    def total_budget(self) -> float:
        """Seconds the whole run may spend, or 0 when it may spend any"""
        return 0.0 if self.no_time_limit else sum(stage.budget for stage in self.stages)


@dataclass(frozen=True)
class SolverDefaults:
    """Single source of truth for the solver and data defaults"""
    max_TO: float = 4.0
    max_DELTA: float = 4.0
    max_DR: int = 2
    max_PDS: int = 2
    # Professor categories the objectives leave out: substitutes, volunteers
    # and externals. Only substitutes need it, since the other two have no
    # minimum load anyway.
    excluded_categories: tuple[str, ...] = ("S", "V", "E")
    # Only the ratio matters: each stage takes a share of the time left, and
    # what it leaves unused passes forward, never back. Objectives 1 and 3 sum
    # over every professor and get most of it; the balance objectives get
    # little, since time left over after the last stage is lost.
    max_time_obj1: float = 50.0
    max_time_obj2: float = 10.0
    max_time_obj3: float = 50.0
    max_time_obj4: float = 10.0
    solver_debug_mode: bool = False
    no_time_limit: bool = False
    relax_obj1: float = 0.99
    # Objective 2 maximizes W_min: a fraction like objective 1's, not a
    # >1 multiplier.
    relax_obj2: float = 0.95
    relax_obj3: int = 2

DEFAULTS = SolverDefaults()


def build_solve_settings(
    max_time_obj1: float,
    max_time_obj2: float,
    max_time_obj3: float,
    max_time_obj4: float,
    solver_debug_mode: bool,
    relax_obj1: float,
    relax_obj2: float,
    relax_obj3: int,
    no_time_limit: bool = DEFAULTS.no_time_limit,
) -> SolveSettings:
    """Bundles the flat per-objective values into one SolveSettings.

    The CLI flags and the /solve query parameters are flat and numbered, and
    have to stay that way; this is the one place they become the object the
    solver actually runs on.

    Args:
        max_time_obj1: Seconds budgeted for objective 1
        max_time_obj2: The same for objective 2
        max_time_obj3: The same for objective 3
        max_time_obj4: The same for objective 4
        solver_debug_mode: Enables CP-SAT's own search log
        relax_obj1: Fraction of objective 1's stage value later stages must
            still reach
        relax_obj2: The same for objective 2
        relax_obj3: Absolute slack on objective 3, in disciplines
        no_time_limit: Runs every stage to optimality, ignoring the budgets
            above

    Returns:
        The four stages in run order, objective 4 carrying no relaxation
    """
    return SolveSettings(
        stages=(
            StageSettings(budget=max_time_obj1, relaxation=relax_obj1),
            StageSettings(budget=max_time_obj2, relaxation=relax_obj2),
            StageSettings(budget=max_time_obj3, relaxation=relax_obj3),
            StageSettings(budget=max_time_obj4),
        ),
        debug=solver_debug_mode,
        no_time_limit=no_time_limit,
    )
