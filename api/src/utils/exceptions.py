class DataValidationError(Exception):
    TAG = "[DATA ERROR]"

    def __init__(self, errors: list[str]) -> None:
        self.errors = errors
        self.tag = self.TAG
        super().__init__(f"{self.tag} " + "; ".join(errors))

class ModelStateError(Exception):
    TAG = "[MODEL ERROR]"

    def __init__(self, error: str) -> None:
        self.error = error
        self.tag = self.TAG
        super().__init__(f"{self.TAG} {error}")
