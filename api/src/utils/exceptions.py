"""Domain exceptions, each carrying the problems behind it"""
from collections.abc import Sequence

from src.utils.problems import Code, Problem


class PDTFModelError(Exception):
    """Base exception for all PDTFModel and solver errors

    Carries two texts: `message` is English, for logs and the CLI, and str()
    prefixes it with TAG; `user_message` is the pt-BR text the UI shows.
    """
    TAG: str = "[ERROR]"

    def __init__(
        self,
        message: str,
        problems: Sequence[Problem] = (),
        *,
        user_message: str,
    ) -> None:
        self.tag: str = self.TAG
        self.message: str = message
        self.user_message: str = user_message
        # Empty when no sheet is responsible; app.py then falls back to the user
        # message.
        self.problems: tuple[Problem, ...] = tuple(problems)
        super().__init__(f"{self.tag} {message}")

    @property
    def errors(self) -> list[str]:
        """Returns every problem as one line, for the CLI and the clipboard."""
        return [problem.message for problem in self.problems]

class DataValidationError(PDTFModelError):
    """Raised when the input data fails validation

    Carries one Problem per failure.
    """
    TAG: str = "[DATA ERROR]"

    def __init__(self, items: Sequence[Problem | str]) -> None:
        # A bare string is prose a caller built itself, with no rule behind it.
        problems: list[Problem] = [
            item if isinstance(item, Problem) else Problem(code=Code.GEN, problem=item)
            for item in items
        ]
        # Problem prose is pt-BR by design and has no English twin to log.
        joined: str = "; ".join(problem.message for problem in problems)
        super().__init__(joined, problems, user_message=joined)

class ModelStateError(PDTFModelError):
    """Raised when building the model's variables and constraints goes wrong"""
    TAG: str = "[MODEL ERROR]"

class ModelInfeasibleError(PDTFModelError):
    """Raised when the model is proven infeasible"""
    TAG: str = "[MODEL INFEASIBLE]"

class SolverTimeLimitError(PDTFModelError):
    """Raised when the solver times out without a feasible solution"""
    TAG: str = "[SOLVER ERROR]"
