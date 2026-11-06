"""Valores padrão do otimizador e dos dados."""
from dataclasses import dataclass


@dataclass(frozen=True)
class StageSettings:
    """Orçamento e fator de relaxação de uma etapa.

    Attributes:
        budget: Segundos da etapa; o que sobrar passa às etapas seguintes.
        relaxation: Nas etapas 1 e 2 (maximização), fração do ótimo que as
            seguintes devem manter. Na etapa 3 (minimização), folga absoluta
            em disciplinas. Ignorado na última etapa.
    """

    budget: float
    relaxation: float = 0.0


@dataclass(frozen=True)
class SolveSettings:
    """Parâmetros de uma execução de PDTFModel.solve().

    Attributes:
        debug: Ativa o log de busca do CP-SAT.
        no_time_limit: Cada etapa roda até provar a otimalidade; só pular ou
            interromper a encerram antes.
    """

    stages: tuple[StageSettings, ...]
    debug: bool = False
    no_time_limit: bool = False

    @property
    def total_budget(self) -> float:
        """Segundos que a execução pode gastar, ou 0 sem limite de tempo."""
        return 0.0 if self.no_time_limit else sum(stage.budget for stage in self.stages)


@dataclass(frozen=True)
class SolverDefaults:
    """Padrões da CLI, da API e dos testes.

    ui/src/defaults.json repete estes valores; tests/test_ui_defaults.py falha
    se divergirem.
    """
    max_TO: int = 4
    max_DELTA: int = 4
    max_DR: int = 2
    max_PDS: int = 2
    # Substitutos, voluntários e externos ficam fora dos objetivos.
    excluded_categories: tuple[str, ...] = ("S", "V", "E")
    # O tempo que a última etapa não usa se perde, então as etapas de
    # equilíbrio recebem pouco.
    max_time_obj1: float = 150.0
    max_time_obj2: float = 30.0
    max_time_obj3: float = 150.0
    max_time_obj4: float = 30.0
    solver_debug_mode: bool = False
    no_time_limit: bool = False
    # Sem folga: cada etapa mantém exatamente o valor das anteriores.
    relax_obj1: float = 1.0
    relax_obj2: float = 1.0
    relax_obj3: int = 0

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
    """Monta um SolveSettings a partir das flags da CLI ou da query de /solve.

    Ver StageSettings para o significado de `relax_obj*`.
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
