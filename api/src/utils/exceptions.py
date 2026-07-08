from typing import List

class TCCModelError(Exception):
    """
    Base exception for all TCC Model and Solver errors.
    Handles uniform tag formatting and messaging automatically.
    """
    TAG: str = "[ERROR]"

    def __init__(self, message: str) -> None:
        self.tag: str = self.TAG
        self.message: str = message
        super().__init__(f"{self.tag} {message}")


class DataValidationError(TCCModelError):
    """
    Raised when the input data's validation failed.
    Keeps a programmatic list of specific validation failures.
    """
    TAG: str = "[DATA ERROR]"

    def __init__(self, errors: List[str]) -> None:
        self.errors: List[str] = errors
        super().__init__("; ".join(errors))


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
