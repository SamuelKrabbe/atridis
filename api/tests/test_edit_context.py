"""Contexto da instância que /edit/context entrega ao editor de soluções.

O editor recalcula R3-R7 e os objetivos sozinho, então cada limite e peso
daqui tem de ser o que o modelo usaria. Peso 0 não é enviado, e os
professores que entram nos objetivos vêm nomeados para o cliente não ter de
deduzi-los.
"""
import asyncio
import json
from typing import Any

import app as api
from src.data import Data
from src.edit import edit_context
from src.model import PDTFModel
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, professor


def small_data() -> Data:
    """A tem carga mínima, B é substituto e C só está ativo no semestre 1.

    DA 1 é pré-atribuída a A; PDS1 é elegível para A e C.
    """
    return make_data(
        profs=[
            professor("A", min_load=(4, 0), max_TO=6, max_DELTA=3, max_DR=1),
            professor("B", category="S", min_load=(4, 0)),
            professor("C", active=(1, 0)),
        ],
        discs=[discipline("DA", hours=4), discipline("PDS1", hours=2)],
        classes=[
            klass("DA", semester=1, number=1, preassigned="A"),
            klass("DA", semester=1, number=2),
            klass("PDS1", semester=1, number=1),
        ],
        eligibility={"A": ["DA", "PDS1"], "B": ["DA"], "C": ["PDS1"]},
        max_PDS=3,
    )


def by_alias(context: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {prof["alias"]: prof for prof in context["professors"]}


def test_the_context_survives_json_encoding() -> None:
    context: dict[str, Any] = edit_context(small_data())

    assert json.loads(json.dumps(context)) == context


def test_professors_carry_their_resolved_bounds() -> None:
    context: dict[str, Any] = edit_context(small_data())
    profs = by_alias(context)

    assert context["semesters"] == [1, 2]
    assert context["max_pds"] == 3
    assert profs["A"]["name"] == "Professor A"
    assert profs["A"]["category"] == "Q"
    assert profs["A"]["min_load"] == [4, 0]
    assert profs["A"]["max_overload"] == 6
    assert profs["A"]["max_imbalance"] == 3
    assert profs["A"]["max_repetition"] == 1
    assert profs["C"]["active"] == [True, False]


def test_objective_membership_follows_the_model() -> None:
    data: Data = small_data()
    profs = by_alias(edit_context(data))
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    in_model: set[str] = {data.id_to_prof[prof_id] for prof_id in model.P_otm}

    assert profs["B"]["excluded"] is True
    assert profs["B"]["guaranteed_class"] is True
    assert profs["C"]["guaranteed_class"] is False
    assert {alias for alias, prof in profs.items() if prof["in_objectives"]} == in_model == {"A"}


def test_classes_carry_only_positive_weights() -> None:
    classes = edit_context(small_data())["classes"]

    # Pré-atribuída: 10 para A, 0 para os demais.
    assert classes[0]["weights"] == {"A": 10}
    assert classes[1]["weights"] == {"A": 1, "B": 1}
    assert classes[2]["weights"] == {"A": 1, "C": 1}


def test_classes_name_their_preassignment_and_pds() -> None:
    classes = edit_context(small_data())["classes"]

    assert classes[0]["preassigned"] == "A"
    assert classes[1]["preassigned"] is None
    assert [c["pds"] for c in classes] == [False, False, True]
    assert classes[2] | {"weights": None} == {
        "line": 4, "semester": 1, "discipline": "PDS1", "discipline_name": "Discipline PDS1",
        "number": 1, "hours": 2, "shift": "M", "pds": True, "preassigned": None,
        "weights": None,
    }


def test_the_shift_is_read_by_position_whatever_its_header() -> None:
    """O DataLoader mantém o cabeçalho original nas colunas descritivas."""
    data: Data = small_data()
    assert "Turno" not in data.classes.columns

    assert {c["shift"] for c in edit_context(data)["classes"]} == {"M"}


def test_the_scale_is_the_models() -> None:
    assert edit_context(small_data())["scale"] == PDTFModel.SCALE


def test_the_endpoint_answers_with_the_context() -> None:
    data: Data = small_data()

    assert asyncio.run(api.get_edit_context(data=data)) == edit_context(data)
