from collections.abc import Sequence

from src.utils.problems import Code, Problem


class TCCModelError(Exception):
    """Base exception for all TCC Model and Solver errors. Prefixes messages with TAG."""
    TAG: str = "[ERROR]"

    def __init__(self, message: str, problems: Sequence[Problem] = ()) -> None:
        self.tag: str = self.TAG
        self.message: str = message
        # Empty when no sheet is responsible; app.py then falls back to the message
        self.problems: tuple[Problem, ...] = tuple(problems)
        super().__init__(f"{self.tag} {message}")

    @property
    def errors(self) -> list[str]:
        """Every problem as one line, for the CLI and the clipboard."""
        return [problem.message for problem in self.problems]

class DataValidationError(TCCModelError):
    """
    Raised when the input data's validation failed.
    Keeps a programmatic list of specific validation failures.
    """
    TAG: str = "[DATA ERROR]"

    def __init__(self, items: Sequence[Problem | str]) -> None:
        # A bare string is prose a caller built itself, with no rule behind it
        problems: list[Problem] = [
            item if isinstance(item, Problem) else Problem(code=Code.GEN, problem=item)
            for item in items
        ]
        super().__init__("; ".join(problem.message for problem in problems), problems)

class ModelStateError(TCCModelError):
    """
    Raised when there's an error in the creation of the model's variables and constraints.
    """
    TAG: str = "[MODEL ERROR]"

class ModelInfeasibleError(TCCModelError):
    """
    Raised when the optimization model is mathematically proven to be infeasible.
    """
    TAG: str = "[MODEL INFEASIBLE]"

class SolverTimeLimitError(TCCModelError):
    """
    Raised when the solver times out without finding a feasible solution.
    """
    TAG: str = "[SOLVER ERROR]"
