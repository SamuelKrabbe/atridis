"""Exceções de domínio, cada uma com os problemas que a causaram."""
from collections.abc import Sequence

from src.utils.problems import Code, Problem


class PDTFModelError(Exception):
    """Base de todos os erros do PDTFModel e do otimizador.

    `message` (inglês) vai para log e CLI; `user_message` (pt-BR) é o único
    texto que a UI mostra.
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
        # Vazio se nenhuma planilha é a causa; app.py cai na user_message.
        self.problems: tuple[Problem, ...] = tuple(problems)
        super().__init__(f"{self.tag} {message}")

    @property
    def errors(self) -> list[str]:
        """Um problema por linha, para a CLI."""
        return [problem.message for problem in self.problems]

class DataValidationError(PDTFModelError):
    """Entrada reprovada na validação; um Problem por falha."""
    TAG: str = "[DATA ERROR]"

    def __init__(self, items: Sequence[Problem | str]) -> None:
        # Uma str solta não tem regra por trás: vira GEN.
        problems: list[Problem] = [
            item if isinstance(item, Problem) else Problem(code=Code.GEN, problem=item)
            for item in items
        ]
        # Problem só tem texto em pt-BR, então o log recebe o mesmo texto.
        joined: str = "; ".join(problem.message for problem in problems)
        super().__init__(joined, problems, user_message=joined)

class ModelStateError(PDTFModelError):
    """Falha ao montar variáveis e restrições."""
    TAG: str = "[MODEL ERROR]"

class ModelInfeasibleError(PDTFModelError):
    """O modelo foi provado inviável."""
    TAG: str = "[MODEL INFEASIBLE]"

class SolverTimeLimitError(PDTFModelError):
    """O tempo acabou sem nenhuma solução viável."""
    TAG: str = "[SOLVER ERROR]"
