"""Formulação CP-SAT do problema de atribuição de turmas (R1-R7)."""
import math
import threading
import time
from collections import defaultdict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, NoReturn, cast

from ortools.sat.python.cp_model import (
    FEASIBLE,
    INFEASIBLE,
    OPTIMAL,
    UNKNOWN,
    Constraint,
    CpModel,
    CpSolver,
    CpSolverSolutionCallback,
    CpSolverStatus,
    IntVar,
    LinearExpr,
)

from src.config import SolveSettings
from src.data import Data
from src.data.constants import Constants
from src.model.control import NullControl, SolveControl, StagePlan, StageValues
from src.utils.exceptions import (
    DataValidationError,
    ModelInfeasibleError,
    ModelStateError,
    SolverTimeLimitError,
)
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, ErrorTarget, Problem, Sheet


def format_objective(key: str, value: float) -> float | int:
    """Arredonda o valor de um objetivo, já dividido pela escala.

    Returns:
        Um int no objetivo 4 (conta disciplinas); 2 casas decimais nos demais.
    """
    return int(value) if key == "4" else round(value, 2)


def relative_gap(abs_gap: float | None, bound: float | None) -> float | None:
    """Gap relativo ao limite (não ao valor da etapa), em percentual.

    Returns:
        None se nenhum limite foi provado.
    """
    if abs_gap is None or bound is None:
        return None
    if bound == 0.0:
        # Com limite zero, qualquer distância restante conta como 100%.
        return 0.0 if abs_gap == 0.0 else 100.0
    return round(abs(abs_gap) / abs(bound) * 100, 2)


def measure_stage(key: str, scale: int, raw_value: float, raw_bound: float) -> StageValues:
    """Converte valor e limite brutos para a escala do relatório e mede o gap.

    Args:
        raw_bound: Limite nas unidades inteiras do modelo; infinito enquanto
            nenhum for provado, caso em que os gaps saem None.
    """
    proven: bool = math.isfinite(raw_bound)
    bound: float | None = round(raw_bound / scale, 2) if proven else None
    abs_gap: float | None = round(abs(raw_value - raw_bound) / scale, 2) if proven else None
    return StageValues(
        stage_value=format_objective(key, raw_value / scale),
        bound=bound,
        abs_gap=abs_gap,
        rel_gap=relative_gap(abs_gap, bound),
    )


@dataclass(frozen=True)
class Stage:
    """Uma etapa da otimização lexicográfica.

    Attributes:
        scale: Divisor da expressão inteira até o valor do relatório:
            SCALE * |P_otm| para mean(W_p), SCALE para W_min, |P_otm| para
            mean(N_p), 1 para N_max.
        expr: Monta a expressão do objetivo; chamada de novo no fim da
            execução para reler o valor final.
        budget: Segundos configurados para a etapa.
        bound: Impõe o resultado da etapa, já com o fator de relaxação, às
            etapas seguintes. None na última.
    """

    key: str
    label: str
    scale: int
    sense: str
    expr: Callable[[], LinearExpr]
    budget: float
    bound: Callable[[LinearExpr, int], Constraint] | None


class _IncumbentCounter(CpSolverSolutionCallback):
    """Conta as soluções de uma etapa, envia cada uma e guarda a última.

    Durante a busca, o CP-SAT só expõe o limite e os valores dentro deste
    callback. Quem segura `lock` congela `assignment`.

    Attributes:
        assignment: Pares (turma, professor) da última solução; começa com a
            da etapa anterior, ou None se ainda não houve nenhuma.
    """

    def __init__(
        self,
        control: SolveControl,
        key: str,
        scale: int,
        x_cp: Mapping[tuple[Any, Any], IntVar],
        assignment: list[tuple[int, int]] | None,
    ) -> None:
        super().__init__()
        self.count: int = 0
        self.lock: threading.Lock = threading.Lock()
        self.assignment: list[tuple[int, int]] | None = assignment
        self._control: SolveControl = control
        self._key: str = key
        self._scale: int = scale
        self._x_cp: Mapping[tuple[Any, Any], IntVar] = x_cp

    def on_solution_callback(self) -> None:
        with self.lock:
            self.count += 1
            self.assignment = [
                pair for pair, variable in self._x_cp.items() if self.boolean_value(variable)
            ]
            self._control.solution_found(
                self.count,
                measure_stage(
                    self._key, self._scale, self.objective_value, self.best_objective_bound
                ),
            )


class PDTFModel:
    """Formulação CP-SAT do problema de atribuição de turmas.

    Resolve os 4 objetivos em ordem lexicográfica:

      1. max mean(W_p)  satisfação global
      2. max W_min      equilíbrio da satisfação
      3. min mean(N_p)  fragmentação global
      4. min N_max      equilíbrio da fragmentação

    O resultado de cada etapa, com seu fator de relaxação, restringe as
    seguintes.

    Attributes:
        final_status: OPTIMAL só se as quatro etapas provaram otimalidade.
        stage_statuses: Status do CP-SAT por etapa, chaves "1" a "4".
        stage_solutions: Soluções encontradas por etapa, mesmas chaves.
        metrics: Tempos, status e valores das etapas, com as chaves que o
            Reporter lê.
        x_cp, y_pd, STL_ps, ATL_p, TO_p, DELTA_p, N_p, W_p: Variáveis por id;
            vazias até build().
        P_otm: Professores que entram nos objetivos, na ordem da planilha.
        fixed: Turmas fixadas no editor (id da turma -> id do professor).
            Não são pré-atribuições: W_cp, y_pd, N_p e P_otm não mudam.
        incumbent: Pares (turma, professor) da melhor solução até agora;
            None antes da primeira.
        paused_time: Segundos passados em pausa, que não contam em nenhum
            tempo da execução.
    """

    # O CP-SAT só opera com inteiros; W_p é escalado para manter 2 decimais.
    SCALE: int = 100
    CONTROL_POLL_SECONDS: float = 0.25
    STAGE_COUNT: int = 4
    # Uma célula de tempo vazia pareceria medição ausente.
    NO_LIMIT_LABEL: str = "Sem limite"

    def __init__(
        self, data: Data, logger: ExecutionLogger, fixed: Mapping[int, int] | None = None
    ) -> None:
        self.data: Data = data
        self.logger: ExecutionLogger = logger
        self.fixed: dict[int, int] = dict(fixed or {})
        self.model: CpModel = CpModel()
        self.solver: CpSolver = CpSolver()

        self.start_time: float = 0.0
        self.solver_total_time: float = 0.0
        self.solved_successfully: bool = False
        self.final_status: str = "Model has not been solved yet."
        self.stage_statuses: dict[str, str] = {}
        # O registro de progresso some quando a execução termina; esta é a
        # única fonte da contagem depois disso.
        self.stage_solutions: dict[str, int] = {}
        self.metrics: dict[str, Any] = {}
        self.incumbent: list[tuple[int, int]] | None = None
        self.paused_time: float = 0.0
        self._paused_in_search: float = 0.0

        self.x_cp: dict[tuple[Any, Any], IntVar] = {}
        self.y_pd: dict[tuple[Any, Any], IntVar] = {}
        self.STL_ps: dict[tuple[Any, Any], IntVar] = {}
        self.ATL_p: dict[Any, IntVar] = {}
        self.TO_p: dict[Any, IntVar] = {}
        self.DELTA_p: dict[Any, IntVar] = {}
        self.N_p: dict[Any, IntVar] = {}
        self.W_p: dict[Any, IntVar] = {}
        self.P_otm: list[Any] = []
        self.W_min: IntVar = cast(IntVar, None)
        self.N_max: IntVar = cast(IntVar, None)

    def build(self) -> None:
        """Cria as variáveis e as restrições R1-R7 e das turmas fixadas.

        Raises:
            DataValidationError: Nenhum professor entra nos objetivos.
            ModelStateError: Uma turma fixada num par sem x_cp, que
                fixed_assignments() deveria ter recusado.
        """
        self._build_variables()
        self._build_constraints()

    def _active_clock(self) -> float:
        """Relógio que para durante as pausas."""
        return time.perf_counter() - self.paused_time

    def _elapsed(self) -> float:
        """Segundos da execução, sem as pausas."""
        return self._active_clock() - self.start_time

    def _pause(
        self, control: SolveControl, counter: _IncumbentCounter, stage_key: str, searching: bool
    ) -> None:
        """Entrega a melhor solução até agora e espera a ordem de continuar.

        Segura o lock do contador: nenhuma solução nova entra na pausa.
        """
        with counter.lock:
            started: float = time.perf_counter()
            control.pause(counter.assignment)
            paused: float = time.perf_counter() - started
        self.paused_time += paused
        if searching:
            self._paused_in_search += paused
        self.logger.log(f"Stage {stage_key} paused for {paused:.2f}s.")

    def _next_command(
        self, control: SolveControl, counter: _IncumbentCounter, stage_key: str, searching: bool
    ) -> str | None:
        """Atende as pausas pedidas e devolve o próximo SKIP ou ABORT, se há."""
        while True:
            command: str | None = control.command()
            if command != "PAUSE":
                return command
            self._pause(control, counter, stage_key, searching)

    def _run_stage(
        self, control: SolveControl, stage: Stage, stage_time: float
    ) -> tuple[CpSolverStatus | None, int, str | None]:
        """Resolve a etapa numa thread e consulta os comandos enquanto isso.

        O callback do CP-SAT só dispara com solução nova, então não serve para
        ouvir um ABORT. stop_search() é repetido a cada consulta porque não faz
        nada até CpSolver.solve() montar o wrapper interno.

        Não use max_time_in_seconds: o relógio do CP-SAT corre na pausa.

        Args:
            stage_time: Segundos de busca da etapa, sem as pausas; infinito
                sem limite de tempo.

        Returns:
            Status do CP-SAT, soluções encontradas e o comando recebido, se
            houve. Status None: um comando já pendente impediu a etapa.
        """
        counter: _IncumbentCounter = _IncumbentCounter(
            control, stage.key, stage.scale, self.x_cp, self.incumbent
        )
        self._paused_in_search = 0.0

        pending: str | None = self._next_command(control, counter, stage.key, searching=False)
        if pending is not None:
            return None, 0, pending

        outcome: dict[str, CpSolverStatus] = {}
        failure: list[BaseException] = []

        def run() -> None:
            try:
                outcome["status"] = self.solver.solve(self.model, counter)
            except BaseException as exc:
                failure.append(exc)

        stage_start: float = self._active_clock()
        worker: threading.Thread = threading.Thread(target=run, daemon=True)
        worker.start()

        command: str | None = None
        try:
            while worker.is_alive():
                remaining: float = stage_time - (self._active_clock() - stage_start)
                worker.join(
                    min(self.CONTROL_POLL_SECONDS, remaining) if remaining > 0
                    else self.CONTROL_POLL_SECONDS
                )
                if command is None:
                    command = self._next_command(control, counter, stage.key, searching=True)
                out_of_time: bool = self._active_clock() - stage_start >= stage_time
                if command is not None or out_of_time:
                    self.solver.stop_search()
                else:
                    control.heartbeat(self._elapsed())
        finally:
            # Se o control levantar (Redis fora, por exemplo), a busca seguiria
            # ocupando uma CPU até o fim do tempo da etapa.
            while worker.is_alive():
                self.solver.stop_search()
                worker.join(self.CONTROL_POLL_SECONDS)

        if failure:
            raise failure[0]

        self.incumbent = counter.assignment
        return outcome["status"], counter.count, command

    def _build_stages(self, settings: SolveSettings) -> list[Stage]:
        """Monta as etapas com o tempo e o fator de relaxação de cada uma."""
        model: CpModel = self.model
        relax_obj1: float = settings.stages[0].relaxation
        relax_obj2: float = settings.stages[1].relaxation
        # Aplicada à soma, não à média: a folga conta disciplinas em todo P_otm
        # e precisa ser inteira.
        relax_obj3: int = int(settings.stages[2].relaxation)
        # As médias são otimizadas como somas (|P_otm| é fixo); a divisão só
        # acontece no relatório.
        professor_count: int = len(self.P_otm)

        return [
            Stage(  # max mean(W_p)
                key="1", label="Satisfação global", sense="max",
                scale=self.SCALE * professor_count,
                budget=settings.stages[0].budget,
                expr=lambda: LinearExpr.sum(
                    [self.W_p[prof_id] for prof_id in self.P_otm]
                ),
                bound=lambda expr, val: model.add(expr >= int(val * relax_obj1)),
            ),
            Stage(  # max W_min
                key="2", label="Equilíbrio da satisfação", sense="max", scale=self.SCALE,
                budget=settings.stages[1].budget,
                expr=lambda: self.W_min,
                bound=lambda expr, val: model.add(expr >= int(val * relax_obj2)),
            ),
            Stage(  # min mean(N_p)
                key="3", label="Fragmentação global", sense="min",
                scale=professor_count,
                budget=settings.stages[2].budget,
                expr=lambda: LinearExpr.sum(
                    [self.N_p[prof_id] for prof_id in self.P_otm]
                ),
                bound=lambda expr, val: model.add(expr <= val + relax_obj3),
            ),
            Stage(  # min N_max
                key="4", label="Equilíbrio da fragmentação", sense="min", scale=1,
                budget=settings.stages[3].budget,
                expr=lambda: self.N_max,
                bound=None,
            ),
        ]

    @staticmethod
    def _stage_time_budget(remaining_budgets: Sequence[float], time_left: float) -> float:
        """Reparte o tempo restante proporcionalmente aos tempos configurados.

        Args:
            remaining_budgets: Tempos configurados da próxima etapa e das
                seguintes, nessa ordem.

        Returns:
            Segundos da próxima etapa, no mínimo 1: com tempo zero o CP-SAT
            devolve UNKNOWN na hora.
        """
        total_remaining: float = sum(remaining_budgets)
        if total_remaining <= 0:
            return 1.0
        return max(1.0, time_left * remaining_budgets[0] / total_remaining)

    def _mark_remaining_skipped(self, stages: Sequence[Stage], from_index: int) -> None:
        for later in stages[from_index:]:
            self.stage_statuses[later.key] = "SKIPPED"
            self.metrics[f"status_obj_{later.key}"] = "SKIPPED"

    def _raise_for_stage_status(
        self, stage: Stage, status: CpSolverStatus, command: str | None, stage_time: float
    ) -> NoReturn:
        """Levanta o erro de uma etapa que terminou sem solução.

        Args:
            command: O comando que parou a etapa, se houve. Uma busca parada
                também dá UNKNOWN, que não pode virar erro de tempo esgotado.
            stage_time: Segundos dados à etapa; infinito sem limite de tempo.

        Raises:
            ModelInfeasibleError: A etapa provou o modelo inviável; traz os
                limites em conflito como problemas. Vale mesmo com um comando
                pendente.
            ModelStateError: Execução interrompida, busca parada sem limite de
                tempo ou status inesperado.
            SolverTimeLimitError: A etapa foi pulada ou esgotou o tempo.
        """
        if status == INFEASIBLE:
            diagnosis, violations = self._diagnose_infeasibility()
            msg = f"Stage {stage.key} failed: Model is INFEASIBLE."
            self.logger.log(
                msg + "".join(f"\n  - {v.message}" for v in violations), level="ERROR"
            )
            raise ModelInfeasibleError(
                msg, problems=violations,
                user_message=self._infeasible_message(
                    stage, diagnosis, violations, pinned=bool(self.fixed)
                ),
            )

        if command == "ABORT":
            msg = f"Run aborted during stage {stage.key} before any solution was found."
            self.logger.log(msg, level="ERROR")
            raise ModelStateError(msg, user_message=(
                f"A execução foi interrompida na etapa {stage.key}, antes de encontrar "
                "qualquer solução."
            ))

        if command == "SKIP":
            msg = f"Stage {stage.key} was skipped before any solution was found."
            self.logger.log(msg, level="ERROR")
            raise SolverTimeLimitError(msg, user_message=(
                f"A etapa {stage.key} foi pulada antes de encontrar qualquer solução."
            ))

        if status == UNKNOWN:
            # Sem limite de tempo, um 408 mandaria aumentar um tempo que não há.
            if math.isinf(stage_time):
                msg = f"Stage {stage.key} failed: Solver stopped before finding a solution."
                self.logger.log(msg, level="ERROR")
                raise ModelStateError(msg, user_message=(
                    f"A etapa {stage.key} parou antes de encontrar uma solução."
                ))

            msg = f"Stage {stage.key} failed: Solver timed out after {stage_time:.2f}s."
            self.logger.log(msg, level="ERROR")
            seconds: str = f"{stage_time:.1f}".replace(".", ",")
            raise SolverTimeLimitError(msg, user_message=(
                f"A etapa {stage.key} esgotou seu tempo ({seconds} s) antes de encontrar "
                "uma solução. Aumente o tempo máximo dessa etapa."
            ))

        status_name: str = self.solver.status_name(status)
        raise ModelStateError(
            f"Stage {stage.key} terminated with status: {status_name}.",
            user_message=(
                f"A etapa {stage.key} terminou com um status inesperado do otimizador "
                f"({status_name})."
            ),
        )

    def solve(self, settings: SolveSettings, control: SolveControl | None = None) -> None:
        """Roda as 4 etapas; o resultado de cada uma restringe as seguintes.

        Args:
            settings: Tempo e fator de relaxação de exatamente STAGE_COUNT
                etapas. Sem limite de tempo, cada etapa roda até provar a
                otimalidade.
            control: Recebe o progresso e envia comandos; o padrão (CLI)
                descarta tudo.

        Raises:
            ModelStateError: build() não rodou, `settings` não tem
                STAGE_COUNT etapas, a execução foi interrompida antes de
                qualquer solução ou uma etapa terminou com status inesperado.
            ModelInfeasibleError: Uma etapa provou o modelo inviável; traz os
                limites em conflito como problemas.
            SolverTimeLimitError: Uma etapa esgotou o tempo sem solução.
        """
        model: CpModel = self.model
        solver: CpSolver = self.solver
        control = control or NullControl()

        if not self.P_otm:
            raise ModelStateError(
                "solve() was called before build().",
                user_message=(
                    "O otimizador foi chamado antes de o modelo ser montado. Isso é um erro "
                    "do Atridis, não das planilhas: informe o problema."
                ),
            )

        if len(settings.stages) != self.STAGE_COUNT:
            raise ModelStateError(
                f"The solve needs settings for {self.STAGE_COUNT} stages, "
                f"but {len(settings.stages)} were given.",
                user_message=(
                    f"A execução precisa da configuração de {self.STAGE_COUNT} etapas, "
                    f"mas recebeu {len(settings.stages)}."
                ),
            )

        total_max_time: float = settings.total_budget

        self.start_time = time.perf_counter()
        self.paused_time = 0.0
        self.incumbent = None
        aborted: bool = False
        self.solver_total_time = 0.0
        self.solved_successfully = False
        self.final_status = "Model has not been solved yet."
        self.stage_statuses = {}
        self.stage_solutions = {}
        # Nas unidades das tabelas de resultado: folga em percentual nos
        # objetivos 1 e 2, em disciplinas no objetivo 3.
        self.metrics = {
            "relax_obj1": round((1 - settings.stages[0].relaxation) * 100, 2),
            "relax_obj2": round((1 - settings.stages[1].relaxation) * 100, 2),
            "relax_obj3": int(settings.stages[2].relaxation),
        }

        self.logger.header("Initializing Optimization Solver")
        self.logger.log(
            "Total solver time: no limit" if settings.no_time_limit
            else f"Total solver time set to: {total_max_time:.2f}s"
        )
        solver.parameters.log_search_progress = settings.debug

        stages: list[Stage] = self._build_stages(settings)

        control.run_started(
            total_max_time,
            [StagePlan(key=stage.key, label=stage.label) for stage in stages],
        )

        for stage_index, stage in enumerate(stages):
            expression: LinearExpr = stage.expr()
            if stage.sense == "max":
                model.maximize(expression)
            else:
                model.minimize(expression)

            stage_time: float
            if settings.no_time_limit:
                stage_time = math.inf
            else:
                time_left: float = total_max_time - self._elapsed()
                stage_time = self._stage_time_budget(
                    [later.budget for later in stages[stage_index:]], time_left
                )

            self.metrics[f"max_time_obj_{stage.key}"] = (
                self.NO_LIMIT_LABEL if settings.no_time_limit else round(stage_time, 2)
            )
            self.logger.log(
                f"Solving stage {stage.key}/{len(stages)}: {stage.label} "
                + ("(no time limit)" if settings.no_time_limit
                   else f"({stage_time:.2f}s allocated)")
            )

            control.stage_started(stage_index, stage.key)

            stage_start_time: float = self._active_clock()
            status: CpSolverStatus | None
            command: str | None
            status, solutions, command = self._run_stage(control, stage, stage_time)
            self.stage_solutions[stage.key] = solutions

            if status is None:
                if stage_index == 0:
                    msg = (
                        f"Run {'aborted' if command == 'ABORT' else 'skipped'} before "
                        f"any solution was found."
                    )
                    self.logger.log(msg, level="ERROR")
                    if command == "ABORT":
                        raise ModelStateError(msg, user_message=(
                            "A execução foi interrompida antes de encontrar qualquer solução."
                        ))
                    raise SolverTimeLimitError(msg, user_message=(
                        "A primeira etapa foi pulada antes de encontrar qualquer solução."
                    ))

                self.stage_statuses[stage.key] = "SKIPPED"
                self.metrics[f"status_obj_{stage.key}"] = "SKIPPED"
                control.stage_finished(stage.key, "SKIPPED", self._elapsed())

                if command == "SKIP":
                    self.logger.log(
                        f"Stage {stage.key} skipped before it started.", level="WARN"
                    )
                    continue

                self._mark_remaining_skipped(stages, stage_index + 1)
                self.logger.log(
                    f"Run aborted before stage {stage.key} started.", level="WARN"
                )
                aborted = True
                break

            self.metrics[f"time_obj_{stage.key}"] = round(
                self._active_clock() - stage_start_time, 2
            )
            # wall_time do CP-SAT conta também o tempo em pausa.
            self.solver_total_time += max(0.0, solver.wall_time - self._paused_in_search)
            unsolved: bool = status == UNKNOWN and self.incumbent is not None
            stage_status: str = "SKIPPED" if unsolved else solver.status_name(status)
            self.stage_statuses[stage.key] = stage_status
            self.metrics[f"status_obj_{stage.key}"] = stage_status
            control.stage_finished(stage.key, stage_status, self._elapsed())

            if unsolved:
                self._restore_incumbent()
                if command == "ABORT":
                    self._mark_remaining_skipped(stages, stage_index + 1)
                    self.logger.log(
                        f"Run aborted during stage {stage.key} before it found a solution.",
                        level="WARN",
                    )
                    aborted = True
                    break
                self.logger.log(
                    f"Stage {stage.key} ended without a solution; keeping the previous one.",
                    level="WARN",
                )
                continue

            if status not in (OPTIMAL, FEASIBLE):
                self._raise_for_stage_status(stage, status, command, stage_time)

            stage_value: int = solver.value(expression)
            result: float = stage_value / stage.scale

            # O limite pode apertar depois da última solução que o callback viu.
            values: StageValues = measure_stage(
                stage.key, stage.scale, stage_value, solver.best_objective_bound
            )
            control.stage_values(stage.key, values)

            self.metrics[f"stage_result_obj_{stage.key}"] = values.stage_value
            self.metrics[f"bound_obj_{stage.key}"] = values.bound
            self.metrics[f"abs_gap_obj_{stage.key}"] = values.abs_gap
            self.metrics[f"gap_obj_{stage.key}"] = values.rel_gap

            abs_gap: float | None = values.abs_gap
            self.logger.log(
                f"Stage {stage.key} optimized successfully. Value recorded: {result:.2f} "
                f"({'no bound proven' if abs_gap is None else f'{abs_gap:.2f} from the bound'})"
            )

            if command == "ABORT":
                self._mark_remaining_skipped(stages, stage_index + 1)
                self.logger.log(
                    f"Run aborted after stage {stage.key}: "
                    f"{len(stages) - stage_index - 1} objective(s) skipped.",
                    level="WARN",
                )
                aborted = True
                break

            if stage.bound is not None:
                stage.bound(expression, stage_value)

            self._add_current_solution_as_hint()

        self.solved_successfully = True

        # As etapas seguintes movem cada objetivo dentro da folga; o valor
        # final precisa ser relido da solução.
        for stage in stages:
            final_value: float = solver.value(stage.expr()) / stage.scale
            self.metrics[f"result_obj_{stage.key}"] = format_objective(
                stage.key, final_value
            )

        self.final_status = (
            "ABORTED" if aborted
            else solver.status_name(OPTIMAL)
            if all(s == solver.status_name(OPTIMAL) for s in self.stage_statuses.values())
            else solver.status_name(FEASIBLE)
        )
        self.metrics["final_status"] = self.final_status

        total_duration: float = self._elapsed()
        self.metrics["total_execution_time"] = round(total_duration, 2)
        self.metrics["solver_total_time"] = round(self.solver_total_time, 2)

        self.logger.header("Final Statistics")
        self.logger.log(f"Status (overall)     : {self.final_status}")
        for stage in stages:
            self.logger.log(
                f"Objective {stage.key} ({stage.label}): "
                f"status={self.stage_statuses.get(stage.key, 'SKIPPED')}, "
                f"stage value={self.metrics.get(f'stage_result_obj_{stage.key}', 'n/a')}, "
                f"bound={self.metrics.get(f'bound_obj_{stage.key}', 'n/a')}, "
                f"final={self.metrics.get(f'result_obj_{stage.key}', 'n/a')}, "
                f"gap={self.metrics.get(f'abs_gap_obj_{stage.key}', 'n/a')} "
                f"({self.metrics.get(f'gap_obj_{stage.key}', 'n/a')}%)"
            )
        self.logger.log(f"Solver total time    : {self.solver_total_time:.2f}s")
        self.logger.log(f"Total execution time : {total_duration:.2f}s")

    # “Pedi e se vos dará. Buscai e achareis. Batei e vos será aberto. Porque
    # todo aquele que pede, recebe. Quem busca, acha. A quem bate, se abrirá.”
    # Mt 7,7-8

    def _restore_incumbent(self) -> None:
        """Devolve ao solver a melhor solução até agora.

        Uma etapa que termina UNKNOWN deixa o solver sem solução, e
        solver.value() passa a devolver lixo em vez de levantar. Resolve uma
        cópia do modelo com todo x_cp fixado; a cópia mantém os índices, então
        as variáveis do modelo leem a resposta dela.

        Raises:
            ModelStateError: A cópia não aceitou a melhor solução até agora.
        """
        chosen: set[tuple[int, int]] = set(self.incumbent or ())
        replay: CpModel = self.model.clone()
        for pair, variable in self.x_cp.items():
            replay.add(
                replay.get_bool_var_from_proto_index(variable.index) == int(pair in chosen)
            )
        status: CpSolverStatus = self.solver.solve(replay)
        if status not in (OPTIMAL, FEASIBLE):
            status_name: str = self.solver.status_name(status)
            raise ModelStateError(
                f"Restoring the best solution so far ended with status {status_name}.",
                user_message=(
                    "O otimizador não conseguiu recuperar a melhor solução até agora "
                    f"(status {status_name}). Isso é um erro do Atridis, não das "
                    "planilhas: informe o problema."
                ),
            )

    def _add_current_solution_as_hint(self) -> None:
        """Passa a solução atual como ponto de partida da próxima etapa."""
        self.model.clear_hints()
        for _, variable in self.x_cp.items():
            self.model.add_hint(variable, self.solver.value(variable))

    @staticmethod
    def _infeasible_message(
        stage: Stage, diagnosis: CpSolverStatus, violations: list[Problem],
        pinned: bool = False,
    ) -> str:
        """Mensagem de uma etapa INFEASIBLE, dizendo onde procurar o conflito.

        Args:
            diagnosis: Status com que _diagnose_infeasibility() terminou.
            violations: Limites e turmas fixadas no conflito; pode ser vazia.
            pinned: True se a execução tinha turmas fixadas.
        """
        head: str = f"A etapa {stage.key} ({stage.label}) provou que o modelo é inviável."
        if any(problem.code is Code.FIX for problem in violations):
            return (
                f"{head} As turmas fixadas e os limites abaixo não podem ser atendidos ao "
                "mesmo tempo: desafixe ao menos uma das turmas ou relaxe um dos limites e "
                "execute de novo. Outro conflito pode aparecer depois deste."
            )
        if violations:
            return (
                f"{head} Os limites abaixo não podem ser atendidos ao mesmo tempo: relaxe "
                "ao menos um deles e execute de novo. Outro conflito pode aparecer depois "
                "deste."
            )
        # Os limites sozinhos têm solução: o conflito é com uma etapa anterior.
        if diagnosis in (OPTIMAL, FEASIBLE):
            return (
                f"{head} Os limites por professor podem ser atendidos, mas não junto com "
                "os valores que as etapas anteriores fixaram. Aumente o fator de relaxação "
                "das etapas anteriores e execute de novo."
            )
        # Diagnóstico sem tempo, ou R1/R2 sozinhas inviáveis (V3 deveria ter
        # barrado): não há limite a apontar.
        return (
            f"{head} O diagnóstico não conseguiu apontar quais limites estão em conflito. "
            "Confira se a carga horária mínima de cada professor cabe nas turmas para as "
            "quais ele é elegível, os limites TO, Δ, DR e PDS em Limites das restrições e "
            "na planilha Professores, e as turmas pré-atribuídas"
            + (" e fixadas." if pinned else ".")
        )

    def _diagnose_infeasibility(self) -> tuple[CpSolverStatus, list[Problem]]:
        """Aponta os limites e as turmas fixadas que tornam o modelo INFEASIBLE.

        O CP-SAT não diz qual restrição falhou. Este modelo auxiliar tem R1/R2
        e uma suposição (assumption) por limite e por turma fixada; o núcleo
        de inviabilidade sobre elas aponta os culpados.

        Returns:
            O status do diagnóstico e um problema por item do núcleo: R3-R7
            apontando o professor, FIX apontando turma e professor. Lista
            vazia se os limites têm solução, se R1/R2 sozinhas são inviáveis
            ou se os 10 s acabaram; o status distingue os casos.
        """
        data: Data = self.data
        diag_model = CpModel()
        x: dict[tuple[Any, Any], IntVar] = {}

        for class_id in data.classes.index:
            for prof_id in data.profs.index:
                if data.W_cp.get((class_id, prof_id), 0) > 0:
                    x[class_id, prof_id] = diag_model.new_bool_var(f"x[{class_id},{prof_id}]")

        # (R1/R2) iguais às do modelo principal
        for class_id in data.classes.index:
            diag_model.add_exactly_one(
                x[class_id, prof_id] for prof_id in data.profs.index if (class_id, prof_id) in x
            )

        PDS_ids: frozenset[int] = data.PDS_disc_ids
        literals: list[IntVar] = []
        findings: dict[int, Problem] = {}

        def register(
            literal: IntVar, code: Code, problem: str, fix: str, prof_id: int,
            class_id: int | None = None,
        ) -> None:
            literals.append(literal)
            targets: tuple[ErrorTarget, ...] = (data.prof_target(prof_id),)
            if class_id is not None:
                targets = (data.class_target(class_id), *targets)
            findings[literal.index] = Problem(
                code=code, problem=problem, fix=fix, targets=targets
            )

        # build() já recusou turma fixada sem x_cp: o índice sempre existe.
        for class_id, prof_id in self.fixed.items():
            class_num, disc_id, semester = data.id_to_class[class_id]
            pin_lit: IntVar = diag_model.new_bool_var(f"fix[{class_id}]")
            diag_model.add(x[class_id, prof_id] == 1).only_enforce_if(pin_lit)
            register(
                pin_lit, Code.FIX,
                f"A turma '{class_num}' de '{data.id_to_disc[disc_id]}' no semestre {semester} "
                f"está fixada no professor '{data.id_to_prof[prof_id]}'.",
                "Desafixe a turma no editor de solução, ou mova-a para outro professor.",
                prof_id,
                class_id,
            )

        # A célula do professor sobrepõe o padrão; qualquer um pode estar em
        # vigor.
        def raise_limit(column: str, symbol: str) -> str:
            return (
                f"Aumente a coluna '{column}' deste professor na planilha Professores, ou o "
                f"limite padrão {symbol} em Limites das restrições se a célula estiver vazia."
            )

        for prof_id in data.profs.index:
            prof_name: str = data.id_to_prof[prof_id]
            atl_expr = sum(
                data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                for class_id in data.classes.index if (class_id, prof_id) in x
            )

            r3_lit: IntVar = diag_model.new_bool_var(f"r3[{prof_id}]")
            diag_model.add(atl_expr >= data.ATL_min_p[prof_id]).only_enforce_if(r3_lit)
            register(
                r3_lit, Code.R3,
                f"Professor '{prof_name}': não alcança a carga horária mínima anual "
                f"(ATL_min={data.ATL_min_p[prof_id]}).",
                f"Reduza as colunas '{Constants.PROF_MIN_TL} 1' e '{Constants.PROF_MIN_TL} 2' "
                "deste professor, ou torne-o elegível para mais disciplinas na planilha "
                "Elegibilidade.",
                prof_id
            )

            r4_lit: IntVar = diag_model.new_bool_var(f"r4[{prof_id}]")
            diag_model.add(
                atl_expr - data.ATL_min_p[prof_id] <= data.TO_max_p[prof_id]
            ).only_enforce_if(r4_lit)
            register(
                r4_lit, Code.R4,
                f"Professor '{prof_name}': não respeita o limite de carga horária excedente "
                f"(TO_max={data.TO_max_p[prof_id]}).",
                raise_limit(Constants.PROF_MAX_TO, "TO"),
                prof_id
            )

            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                stl_1 = sum(
                    data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                    for class_id in data.classes.index
                    if data.s_c[class_id] == 1 and (class_id, prof_id) in x
                )
                stl_2 = sum(
                    data.H_d[data.d_c[class_id]] * x[class_id, prof_id]
                    for class_id in data.classes.index
                    if data.s_c[class_id] == 2 and (class_id, prof_id) in x
                )
                # Soma por turma, como DELTA_p no modelo principal: por
                # disciplina o teto fica curto, e um domínio curto é uma
                # restrição que nenhuma suposição desliga.
                delta_ub = sum(
                    data.H_d[data.d_c[class_id]]
                    for class_id in data.classes.index if (class_id, prof_id) in x
                )
                delta: IntVar = diag_model.new_int_var(0, delta_ub, f"delta[{prof_id}]")
                diag_model.add_abs_equality(delta, stl_1 - stl_2)
                r5_lit: IntVar = diag_model.new_bool_var(f"r5[{prof_id}]")
                diag_model.add(delta <= data.DELTA_max_p[prof_id]).only_enforce_if(r5_lit)
                register(
                    r5_lit, Code.R5,
                    f"Professor '{prof_name}': não respeita o limite de desbalanceamento "
                    f"entre semestres (DELTA_max={data.DELTA_max_p[prof_id]}).",
                    raise_limit(Constants.PROF_MAX_DELTA, "Δ"),
                    prof_id
                )

            for semester in data.semesters:
                pds_expr = sum(
                    x[class_id, prof_id] for class_id in data.classes.index
                    if data.s_c[class_id] == semester
                    and data.d_c[class_id] in PDS_ids and (class_id, prof_id) in x
                )
                r6_lit: IntVar = diag_model.new_bool_var(f"r6[{prof_id},{semester}]")
                diag_model.add(pds_expr <= data.PDS_max_def).only_enforce_if(r6_lit)
                register(
                    r6_lit, Code.R6,
                    f"Professor '{prof_name}', semestre {semester}: não respeita o limite de "
                    f"{'/'.join(Constants.PDS_DISC_ALIASES)} ({data.PDS_max_def}).",
                    "Aumente o limite PDS em Limites das restrições, ou torne outros "
                    "professores elegíveis para essas disciplinas.",
                    prof_id
                )

            for disc_id in data.discs.index:
                if disc_id in PDS_ids:
                    continue
                disc_expr = sum(
                    x[class_id, prof_id] for class_id in data.classes.index
                    if data.d_c[class_id] == disc_id and (class_id, prof_id) in x
                )
                r7_lit: IntVar = diag_model.new_bool_var(f"r7[{prof_id},{disc_id}]")
                diag_model.add(disc_expr <= data.DR_max_p[prof_id]).only_enforce_if(r7_lit)
                register(
                    r7_lit, Code.R7,
                    f"Professor '{prof_name}': não respeita o limite de repetição de turmas "
                    f"de '{data.id_to_disc[disc_id]}' ({data.DR_max_p[prof_id]}).",
                    raise_limit(Constants.PROF_MAX_DR, "DR"),
                    prof_id
                )

        diag_model.add_assumptions(literals)

        diag_solver = CpSolver()
        diag_solver.parameters.max_time_in_seconds = 10.0
        diagnosis: CpSolverStatus = diag_solver.solve(diag_model)
        if diagnosis != INFEASIBLE:
            # O conflito está fora deste modelo (a restrição de uma etapa
            # anterior, por exemplo) ou o tempo acabou: melhor não culpar nada.
            return diagnosis, []

        core = diag_solver.sufficient_assumptions_for_infeasibility()
        return diagnosis, [
            findings[lit_index] for lit_index in sorted(core) if lit_index in findings
        ]

    def _build_variables(self) -> None:
        """Cria x_cp, y_pd e as variáveis derivadas.

        R2 vale por construção: x_cp só existe onde W_cp > 0.

        Raises:
            DataValidationError: Nenhum professor entra nos objetivos.
        """
        data: Data = self.data
        model: CpModel = self.model

        PDS_ids: frozenset[int] = data.PDS_disc_ids
        N_p_upper_bound: int = len(data.discs) - len(PDS_ids)

        P_atrib: frozenset[int] = data.P_atrib
        self.P_otm = [prof_id for prof_id in data.profs.index if prof_id in data.P_otm]
        # Com P_otm vazio, o CP-SAT trata W_min e N_max como inviáveis.
        if not self.P_otm:
            excluded: str = ", ".join(sorted(data.excluded_categories)) or "nenhuma"
            raise DataValidationError([Problem(
                code=Code.S9,
                problem=(
                    "Nenhum professor entra nos objetivos da otimização: para entrar, é "
                    "preciso ter carga horária mínima ou turma pré-atribuída e não pertencer "
                    f"a uma categoria excluída ({excluded})."
                ),
                fix=(
                    "Defina uma carga horária mínima por semestre para ao menos um professor "
                    "comum."
                ),
                targets=(ErrorTarget(sheet=Sheet.PROFESSORS),),
            )])

        W_p_upper_bound_scaled: int = Constants.WEIGHT_MAX * self.SCALE
        classes_by_semester: dict[int, list[int]] = defaultdict(list)
        for class_id, semester in data.s_c.items():
            classes_by_semester[semester].append(class_id)

        def weighted_H(class_ids: list[int], prof_id: int) -> int:
            return sum(
                data.H_d[data.d_c[class_id]]
                for class_id in class_ids
                if data.W_cp.get((class_id, prof_id), 0) > Constants.WEIGHT_ZERO
            )

        for prof_id in data.profs.index:
            total_possible_ATL: int = weighted_H(list(data.classes.index), prof_id)
            for class_id in data.classes.index:
                if data.W_cp.get((class_id, prof_id), 0) > Constants.WEIGHT_ZERO:
                    self.x_cp[class_id, prof_id] = model.new_bool_var(
                        f"x_cp[{class_id}, {prof_id}]"
                    )

            for semester in data.semesters:
                class_ids: list[int] = classes_by_semester[semester]
                total_possible_STL: int = weighted_H(class_ids, prof_id)
                self.STL_ps[prof_id, semester] = model.new_int_var(
                    0, total_possible_STL, f"STL_ps[{prof_id}, {semester}]"
                )
                semester_classes: list[int] = [
                    class_id for class_id in class_ids if (class_id, prof_id) in self.x_cp
                ]
                model.add(
                    self.STL_ps[prof_id, semester] == LinearExpr.weighted_sum(
                        [self.x_cp[class_id, prof_id] for class_id in semester_classes],
                        [data.H_d[data.d_c[class_id]] for class_id in semester_classes],
                    )
                )

            self.ATL_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"ATL_p[{prof_id}]")
            model.add(
                self.ATL_p[prof_id]
                == LinearExpr.sum([self.STL_ps[prof_id, s] for s in data.semesters])
            )

            # O domínio [0, TO_max_p] já impõe R3 e R4; _build_constraints()
            # as repete explicitamente.
            self.TO_p[prof_id] = model.new_int_var(0, data.TO_max_p[prof_id], f"TO_p[{prof_id}]")
            model.add(self.TO_p[prof_id] == self.ATL_p[prof_id] - data.ATL_min_p[prof_id])

            self.DELTA_p[prof_id] = model.new_int_var(0, total_possible_ATL, f"DELTA_p[{prof_id}]")
            model.add_abs_equality(
                self.DELTA_p[prof_id], self.STL_ps[prof_id, 1] - self.STL_ps[prof_id, 2]
            )

            # Professor inativo nos dois semestres não tem N_p.
            if any(data.A_ps[prof_id, semester] for semester in data.semesters):
                # y_pd ignora turmas pré-atribuídas.
                for disc_id in data.discs.index:
                    self.y_pd[prof_id, disc_id] = model.new_bool_var(
                        f"y_pd[{prof_id}, {disc_id}]"
                    )
                    disc_classes: list[IntVar] = [
                        self.x_cp[class_id, prof_id] for class_id in data.classes.index
                        if data.d_c[class_id] == disc_id
                        and class_id not in data.preassigned
                        and (class_id, prof_id) in self.x_cp
                    ]
                    if disc_classes:
                        model.add_max_equality(self.y_pd[prof_id, disc_id], disc_classes)
                    else:
                        model.add(self.y_pd[prof_id, disc_id] == 0)

                # N_p exclui PDS por definição; o relatório as mostra em PDS_p.
                self.N_p[prof_id] = model.new_int_var(0, N_p_upper_bound, f"N_p[{prof_id}]")
                model.add(
                    self.N_p[prof_id]
                    == LinearExpr.sum([
                        self.y_pd[prof_id, disc_id] for disc_id in data.discs.index
                        if disc_id not in PDS_ids
                    ])
                )

            # W_p = sum(W_cp * x_cp) / sum(x_cp), escalado por causa da divisão
            # inteira. Fora de P_atrib o denominador pode ser 0.
            if prof_id in P_atrib:
                # Teto de turmas: R3/R4 limitam a carga a ATL_min + TO_max, e
                # cada turma ocupa ao menos a carga da mais curta.
                eligible_classes: list[int] = [
                    class_id for class_id in data.classes.index
                    if (class_id, prof_id) in self.x_cp
                ]
                eligible_H: list[int] = [
                    data.H_d[data.d_c[class_id]] for class_id in eligible_classes
                ]
                # P_atrib sempre tem turma elegível (V4 se ATL_min_p > 0, V3 na
                # pré-atribuição). O teto só chega a 0 se R3 e R4 conflitam, e
                # o max(1, ...) evita que um domínio vazio esconda o conflito.
                max_classes: int = max(1, min(
                    len(eligible_H),
                    (data.ATL_min_p[prof_id] + data.TO_max_p[prof_id]) // min(eligible_H),
                ))

                numerator_scaled: IntVar = model.new_int_var(
                    0, Constants.WEIGHT_MAX * max_classes * self.SCALE, f"W_p_num[{prof_id}]"
                )
                # add_division_equality rejeita domínio com 0; P_atrib sempre
                # tem ao menos uma turma.
                denominator: IntVar = model.new_int_var(
                    1, max_classes, f"W_p_den[{prof_id}]"
                )
                eligible_x: list[IntVar] = [
                    self.x_cp[class_id, prof_id] for class_id in eligible_classes
                ]
                model.add(
                    numerator_scaled == LinearExpr.weighted_sum(
                        eligible_x,
                        [
                            self.SCALE * data.W_cp[class_id, prof_id]
                            for class_id in eligible_classes
                        ],
                    )
                )
                model.add(denominator == LinearExpr.sum(eligible_x))
                self.W_p[prof_id] = model.new_int_var(0, W_p_upper_bound_scaled, f"W_p[{prof_id}]")
                model.add_division_equality(
                    self.W_p[prof_id], numerator_scaled, denominator
                )

        # Igualdades, não desigualdades: nas etapas que não otimizam W_min ou
        # N_max a variável ficaria solta, e os relatórios a leem direto.
        self.W_min = model.new_int_var(0, W_p_upper_bound_scaled, "W_min")
        model.add_min_equality(self.W_min, [self.W_p[prof_id] for prof_id in self.P_otm])

        self.N_max = model.new_int_var(0, N_p_upper_bound, "N_max")
        model.add_max_equality(self.N_max, [self.N_p[prof_id] for prof_id in self.P_otm])

    def _build_constraints(self) -> None:
        """Impõe R1-R7 e as turmas fixadas.

        R2 não aparece: vale por construção de x_cp. SolutionChecker usa as
        mesmas tags R.

        Raises:
            ModelStateError: Uma turma fixada num par sem x_cp.
        """
        data: Data = self.data
        model: CpModel = self.model

        PDS_ids: frozenset[int] = data.PDS_disc_ids

        # (R1)
        for class_id in data.classes.index:
            model.add_exactly_one([
                self.x_cp[class_id, prof_id]
                for prof_id in data.profs.index if (class_id, prof_id) in self.x_cp
            ])

        for prof_id in data.profs.index:
            # (R3)
            model.add(self.ATL_p[prof_id] >= data.ATL_min_p[prof_id])
            # (R4)
            model.add(self.TO_p[prof_id] <= data.TO_max_p[prof_id])

            # (R5) Só vale para quem está ativo nos dois semestres.
            if data.A_ps[prof_id, 1] and data.A_ps[prof_id, 2]:
                model.add(self.DELTA_p[prof_id] <= data.DELTA_max_p[prof_id])

            # (R6)
            for semester in data.semesters:
                PDS_classes = [
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.s_c[c_id] == semester and data.d_c[c_id] in PDS_ids
                    and (c_id, prof_id) in self.x_cp
                ]
                model.add(LinearExpr.sum(PDS_classes) <= data.PDS_max_def)

            # (R7) PDS fica de fora: R6 já a limita por semestre.
            for disc_id in data.discs.index:
                if disc_id in PDS_ids:
                    continue
                disc_classes = [
                    self.x_cp[c_id, prof_id] for c_id in data.classes.index
                    if data.d_c[c_id] == disc_id and (c_id, prof_id) in self.x_cp
                ]
                model.add(LinearExpr.sum(disc_classes) <= data.DR_max_p[prof_id])

        # Só x_cp é forçado: ao contrário da pré-atribuição, a turma fixada
        # continua contando em y_pd e N_p.
        for class_id, prof_id in self.fixed.items():
            if (class_id, prof_id) not in self.x_cp:
                raise ModelStateError(
                    f"Class {class_id} is fixed to professor {prof_id}, a pair with W_cp = 0.",
                    user_message=(
                        "Uma turma fixada foi atribuída a um professor que não pode recebê-la. "
                        "Desafixe-a e execute de novo."
                    ),
                )
            model.add(self.x_cp[class_id, prof_id] == 1)
        if self.fixed:
            self.logger.log(f"{len(self.fixed)} class(es) fixed by the user.")
