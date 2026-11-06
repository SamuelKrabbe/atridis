"""Progresso e comandos de uma execução, guardados no Redis.

O progresso tem chave própria: no registro da execução, a thread do otimizador
e quem grava COMPLETED reescreveriam o mesmo valor, e uma escrita se perderia.
"""
import copy
import json
from typing import Any

from src.model.control import StagePlan, StageValues


def job_key(job_id: str) -> str:
    return f"job:{job_id}"


def progress_key(job_id: str) -> str:
    return f"job:{job_id}:progress"


def control_key(job_id: str) -> str:
    return f"job:{job_id}:control"


def watch_key(job_id: str) -> str:
    """Prazo de acompanhamento: sem renovação, a execução se interrompe."""
    return f"job:{job_id}:watch"


def pause_key(job_id: str) -> str:
    """Pausa pedida pelo cliente: existe enquanto ele quer a execução parada."""
    return f"job:{job_id}:pause"


# Sobrevive a um reload e à consulta mais lenta de uma aba em segundo plano, e
# ainda libera em até três minutos a vaga de uma execução abandonada.
WATCH_TTL_SECONDS: int = 180


def renew_watch(client: Any, job_id: str) -> None:
    client.setex(watch_key(job_id), WATCH_TTL_SECONDS, "1")


def read_progress(client: Any, job_id: str) -> dict[str, Any] | None:
    """Devolve o progresso publicado, ou None se a execução não começou."""
    raw: str | None = client.get(progress_key(job_id))
    return json.loads(raw) if raw else None


def request_command(client: Any, job_id: str, command: str, ttl_seconds: int) -> None:
    client.setex(control_key(job_id), ttl_seconds, command)


def clear_progress(client: Any, job_id: str) -> None:
    client.delete(progress_key(job_id))


class RedisSolveControl:
    """Publica o progresso de uma execução e lê o comando pendente.

    Cada callback reescreve o registro inteiro, então o leitor nunca vê um
    registro pela metade.
    """

    def __init__(self, job_id: str, client: Any, ttl_seconds: int) -> None:
        self._job_id: str = job_id
        self._client: Any = client
        self._ttl: int = ttl_seconds
        self._record: dict[str, Any] = {
            "stage_index": 0, "stage_key": "", "stage_label": "",
            "solutions": 0, "elapsed": 0.0, "total_budget": 0.0, "stages": [],
        }
        # ABORT vale para a execução inteira, então é lembrado depois de lido.
        self._aborted: bool = False
        # O heartbeat chega quatro vezes por segundo, mas a barra da UI
        # interpola: basta publicar uma vez por segundo.
        self._beat_published: float = -1.0

    def run_started(self, total_budget: float, stages: list[StagePlan]) -> None:
        self._record["total_budget"] = total_budget
        # Valor, limite e gaps ficam null até a primeira solução da etapa.
        self._record["stages"] = [
            {
                "key": stage.key, "label": stage.label, "status": "PENDING",
                "ended_at": None, "solutions": 0, "stage_value": None,
                "bound": None, "abs_gap": None, "rel_gap": None,
            }
            for stage in stages
        ]
        self._publish()

    def stage_started(self, index: int, key: str) -> None:
        self._record["stage_index"] = index
        self._record["stage_key"] = key
        self._record["solutions"] = 0
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["status"] = "RUNNING"
                self._record["stage_label"] = stage["label"]
        self._publish()

    def stage_finished(self, key: str, status: str, elapsed: float) -> None:
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["status"] = status
                stage["ended_at"] = round(elapsed, 2)
        self._publish()

    def solution_found(self, count: int, values: StageValues) -> None:
        key: str = self._record["stage_key"]
        # Duas cópias de propósito: a do topo é a da etapa atual e habilita
        # Pular; a da linha fica depois que a execução avança.
        self._record["solutions"] = count
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["solutions"] = count
        self._apply_values(key, values)
        self._publish()

    def stage_values(self, key: str, values: StageValues) -> None:
        self._apply_values(key, values)
        self._publish()

    def _apply_values(self, key: str, values: StageValues) -> None:
        for stage in self._record["stages"]:
            if stage["key"] == key:
                stage["stage_value"] = values.stage_value
                stage["bound"] = values.bound
                stage["abs_gap"] = values.abs_gap
                stage["rel_gap"] = values.rel_gap

    # “Disse-lhe Jesus: Eu sou a Ressurreição e a Vida. Aquele que crê em mim,
    # ainda que esteja morto, viverá. E todo aquele que vive e crê em mim,
    # jamais morrerá. Crês nisso?”
    # Jo 11,25-26

    def heartbeat(self, elapsed: float) -> None:
        self._record["elapsed"] = round(elapsed, 2)
        if elapsed - self._beat_published < 1.0:
            return
        self._beat_published = elapsed
        self._publish()

    def progress(self) -> dict[str, Any]:
        """Cópia do registro, inclusive o tempo que o heartbeat não publicou."""
        return copy.deepcopy(self._record)

    def command(self) -> str | None:
        if self._aborted:
            return "ABORT"
        # SKIP vale para uma etapa só, então sai da chave ao ser lido.
        pending: str | None = self._client.getdel(control_key(self._job_id))
        # Sem o prazo de acompanhamento, uma execução sem limite de tempo
        # abandonada ocuparia a vaga do otimizador até provar a otimalidade.
        if pending is None and not self._client.exists(watch_key(self._job_id)):
            pending = "ABORT"
        if pending == "ABORT":
            self._aborted = True
        return pending

    def _publish(self) -> None:
        self._client.setex(
            progress_key(self._job_id), self._ttl, json.dumps(self._record)
        )
        # O registro da execução só é gravado no envio: sem renovar o TTL, uma
        # execução longa o perderia.
        self._client.expire(job_key(self._job_id), self._ttl)
