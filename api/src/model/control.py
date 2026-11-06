"""Recebe o progresso de uma execução e devolve comandos a ela.

É um Protocol para o modelo não depender de Redis: a API publica no registro
da execução; a CLI e os testes usam NullControl.
"""
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class StagePlan:
    """Uma etapa, anunciada antes de a execução começar.

    Attributes:
        key: Número do objetivo, de "1" a "4".
        label: Nome exibido, ex.: "Satisfação global".
    """

    key: str
    label: str


@dataclass(frozen=True)
class StageValues:
    """Valores de uma etapa, já na escala do relatório.

    Attributes:
        bound: Melhor limite provado, ou None enquanto nenhum for finito.
        rel_gap: Gap relativo ao limite, em percentual.
    """

    stage_value: float | int
    bound: float | None
    abs_gap: float | None
    rel_gap: float | None


class SolveControl(Protocol):
    """Recebe o progresso de uma execução e devolve comandos a ela."""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        """Anuncia todas as etapas antes de a primeira rodar.

        Args:
            total_budget: Segundos da execução, ou 0 se não há limite de
                tempo (a barra de progresso fica sem alvo).
        """
        ...

    def stage_started(self, index: int, key: str) -> None:
        ...

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        """Informa o fim de uma etapa.

        Args:
            status: Status do CP-SAT, ou "SKIPPED".
            elapsed: Segundos desde o início da execução; marca o fim da
                faixa da etapa na barra de progresso.
        """
        ...

    def solution_found(self, count: int, values: StageValues) -> None:
        """Informa uma nova melhor solução até agora.

        Args:
            count: Soluções já encontradas na etapa em curso.
        """
        ...

    def stage_values(self, key: str, values: StageValues) -> None:
        """Informa os valores finais de uma etapa.

        Substituem os do último solution_found: o limite pode apertar depois
        da última solução encontrada.
        """
        ...

    def heartbeat(self, elapsed: float) -> None:
        """Informa os segundos desde o início da execução, a cada consulta."""
        ...

    def command(self) -> str | None:
        """Devolve "SKIP", "ABORT", "PAUSE" ou None se não há comando pendente.

        Depois de um ABORT, devolve ABORT sempre.
        """
        ...

    def pause(self, assignment: list[tuple[int, int]] | None) -> None:
        """Entrega a melhor solução até agora e bloqueia até poder continuar.

        Só é chamado depois de command() devolver "PAUSE".

        Args:
            assignment: Pares (id da turma, id do professor), ou None se a
                execução ainda não achou solução.
        """
        ...


class NullControl:
    """Descarta o progresso e nunca envia comandos. Padrão de solve()."""

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        return None

    def stage_started(self, index: int, key: str) -> None:
        return None

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        return None

    def solution_found(self, count: int, values: StageValues) -> None:
        return None

    def stage_values(self, key: str, values: StageValues) -> None:
        return None

    def heartbeat(self, elapsed: float) -> None:
        return None

    def command(self) -> str | None:
        return None

    def pause(self, assignment: list[tuple[int, int]] | None) -> None:
        return None
