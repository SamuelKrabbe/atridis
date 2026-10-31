"""Tests for the classes the solution editor pins before a re-solve

A pin forces one x_cp and nothing else. It is not a preassignment: the class
keeps counting in N_p and the professor's place in P_otm does not move, so
the re-solve scores the user's choice like the solver's own. A bad pin is
refused before the job is queued, naming its CSV line, and pins that cannot
hold together with the bounds are blamed by the infeasibility diagnosis.
"""
import asyncio
import io
import json
from collections.abc import Iterable, Sequence
from typing import Any

import pandas as pd
import pytest
from fastapi import BackgroundTasks
from starlette.datastructures import UploadFile

import app as api
from src.config import build_solve_settings
from src.data import Data
from src.edit import edit_context, fixed_assignments
from src.model import PDTFModel
from src.solve_progress import job_key
from src.utils.exceptions import DataValidationError, ModelInfeasibleError
from src.utils.logger import ExecutionLogger
from src.utils.problems import Code, Problem, Sheet
from tests.builders import discipline, klass, make_data, preference, professor
from tests.test_solve_progress import StubRedis

SETTINGS = build_solve_settings(
    max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=5.0, max_time_obj4=1.0,
    solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
    no_time_limit=False,
)


def pins(rows: Iterable[Sequence[Any]]) -> pd.DataFrame:
    """Semestre, Disciplina, Turma, Professor atribuído, read by position"""
    return pd.DataFrame(list(rows), columns=pd.Index(range(4)))


def preferring_data() -> Data:
    """A wants DA 1 and B wants DA 2; DA 3 is preassigned to A.

    Unpinned, B never takes DA 1: B asked for DA 2 and C, outside the
    objectives, can take DA 1 at no cost.
    """
    return make_data(
        profs=[
            professor("A", min_load=(4, 0)),
            professor("B", min_load=(4, 0)),
            professor("C"),
            professor("OFF", active=(0, 1)),
        ],
        discs=[discipline("DA", hours=4), discipline("DB", hours=4)],
        classes=[
            klass("DA", number=1),
            klass("DA", number=2),
            klass("DA", number=3, preassigned="A"),
            klass("DB", number=1),
        ],
        prefs=[preference("A", "DA", number=1, value=10),
               preference("B", "DA", number=2, value=10)],
        eligibility={"A": ["DA", "DB"], "B": ["DA", "DB"], "C": ["DA"], "OFF": ["DA"]},
    )


def solved(data: Data, fixed: dict[int, int] | None = None) -> PDTFModel:
    model = PDTFModel(data, ExecutionLogger(), fixed)
    model.build()
    model.solve(SETTINGS)
    return model


def assignment(model: PDTFModel) -> dict[tuple[str, int], str]:
    data: Data = model.data
    return {
        (data.id_to_disc[data.d_c[c]], data.id_to_class[c][0]): data.id_to_prof[p]
        for (c, p), var in model.x_cp.items() if model.solver.value(var)
    }


def class_id(data: Data, disc: str, number: int, semester: int = 1) -> int:
    return data.class_to_id[(number, data.disc_to_id[disc], semester)]


def rejection(data: Data, rows: Iterable[Sequence[Any]]) -> list[Problem]:
    with pytest.raises(DataValidationError) as caught:
        fixed_assignments(data, pins(rows))
    assert all(problem.targets == () for problem in caught.value.problems)
    return list(caught.value.problems)


def test_valid_pins_resolve_to_ids() -> None:
    data: Data = preferring_data()

    fixed: dict[int, int] = fixed_assignments(data, pins([
        (1, "DA", 1, "B"),
        (1.0, "DA", "3", "A"),
    ]))

    assert fixed == {
        class_id(data, "DA", 1): data.prof_to_id["B"],
        class_id(data, "DA", 3): data.prof_to_id["A"],
    }


def test_a_pin_overrides_the_solvers_preference() -> None:
    data: Data = preferring_data()
    assert assignment(solved(data))[("DA", 1)] != "B"

    pinned = solved(data, {class_id(data, "DA", 1): data.prof_to_id["B"]})

    assert assignment(pinned)[("DA", 1)] == "B"


def test_a_pinned_class_still_counts_in_the_discipline_count() -> None:
    """A preassigned class adds nothing to N_p; a pinned one does."""
    data: Data = preferring_data()
    C: int = data.prof_to_id["C"]

    model = solved(data, {class_id(data, "DA", 1): C})

    assert model.solver.value(model.y_pd[C, data.disc_to_id["DA"]]) == 1
    assert model.solver.value(model.N_p[C]) == 1


def test_pinning_a_class_on_a_professor_leaves_the_objectives_range_alone() -> None:
    """C has no minimum load, so a pin does not make W_p exist for C."""
    data: Data = preferring_data()
    unpinned = PDTFModel(data, ExecutionLogger())
    unpinned.build()

    pinned = solved(data, {class_id(data, "DA", 1): data.prof_to_id["C"]})

    assert pinned.P_otm == unpinned.P_otm
    assert data.prof_to_id["C"] not in pinned.W_p


def test_no_pins_build_the_same_model_as_before() -> None:
    data: Data = preferring_data()
    plain = PDTFModel(data, ExecutionLogger())
    plain.build()
    empty = PDTFModel(data, ExecutionLogger(), {})
    empty.build()

    assert str(plain.model.proto) == str(empty.model.proto)


def test_an_unknown_professor_is_refused_by_line() -> None:
    [problem] = rejection(preferring_data(), [(1, "DA", 1, "A"), (1, "DA", 2, "NOBODY")])

    assert problem.code is Code.A1
    assert "linha 3" in problem.problem
    assert "'NOBODY'" in problem.problem


def test_an_unknown_class_is_refused_by_line() -> None:
    [problem] = rejection(preferring_data(), [(1, "DA", 9, "A")])

    assert problem.code is Code.A1
    assert "linha 2" in problem.problem
    assert "turma '9'" in problem.problem


def test_an_unknown_discipline_or_a_blank_cell_is_refused() -> None:
    problems = rejection(preferring_data(), [(1, "XX", 1, "A"), (1, "DA", 1, None)])

    assert [problem.code for problem in problems] == [Code.A1, Code.A1]
    assert "'XX'" in problems[0].problem
    assert "vazia" in problems[1].problem


def test_a_fractional_class_number_is_refused() -> None:
    [problem] = rejection(preferring_data(), [(1, "DA", 1.5, "A")])

    assert problem.code is Code.A1


def test_a_class_pinned_twice_names_both_lines() -> None:
    [problem] = rejection(preferring_data(), [(1, "DA", 1, "A"), (1, "DA", 1, "A")])

    assert problem.code is Code.A2
    assert "linhas 2 e 3" in problem.problem


def test_a_preassigned_class_pinned_elsewhere_is_refused() -> None:
    [problem] = rejection(preferring_data(), [(1, "DA", 3, "B")])

    assert problem.code is Code.PRE
    assert "'A'" in problem.problem
    assert "linha 2" in problem.problem


def test_a_pin_with_no_weight_is_refused_with_its_reason() -> None:
    problems = rejection(preferring_data(), [(1, "DB", 1, "C"), (1, "DA", 1, "OFF")])

    assert [problem.code for problem in problems] == [Code.R2, Code.R2]
    assert "não é elegível" in problems[0].problem
    assert "inativo no semestre 1" in problems[1].problem


def test_every_bad_pin_is_reported_at_once() -> None:
    problems = rejection(preferring_data(), [
        (1, "DA", 1, "NOBODY"), (1, "DA", 3, "B"), (1, "DB", 1, "C"),
    ])

    assert [problem.code for problem in problems] == [Code.A1, Code.PRE, Code.R2]


def test_a_file_with_too_few_columns_is_refused() -> None:
    with pytest.raises(DataValidationError) as caught:
        fixed_assignments(preferring_data(), pd.DataFrame([[1, "DA", 1]]))

    assert [problem.code for problem in caught.value.problems] == [Code.A1]


def test_a_file_with_a_header_and_no_pins_is_refused() -> None:
    """Running unpinned would silently drop what the sender meant to keep."""
    with pytest.raises(DataValidationError) as caught:
        fixed_assignments(preferring_data(), pins([]))

    assert [problem.code for problem in caught.value.problems] == [Code.A1]


def test_a_file_with_more_rows_than_classes_is_refused_as_a_whole() -> None:
    rows = [(1, "DA", 1, "A")] * 5

    with pytest.raises(DataValidationError) as caught:
        fixed_assignments(preferring_data(), pins(rows))

    [problem] = caught.value.problems
    assert problem.code is Code.A1
    assert "5 linhas" in problem.problem and "4 turmas" in problem.problem


def test_pins_that_starve_another_professor_are_blamed() -> None:
    """Both DA classes pinned on A leave B nothing to reach their minimum."""
    data = make_data(
        profs=[professor("A", min_load=(4, 0)), professor("B", min_load=(4, 0))],
        discs=[discipline("DA", hours=4)],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )
    A: int = data.prof_to_id["A"]
    model = PDTFModel(data, ExecutionLogger(), {
        class_id(data, "DA", 1): A, class_id(data, "DA", 2): A,
    })
    model.build()

    with pytest.raises(ModelInfeasibleError) as caught:
        model.solve(SETTINGS)

    codes = [problem.code for problem in caught.value.problems]
    assert Code.FIX in codes
    assert Code.R3 in codes
    assert "turmas fixadas" in caught.value.user_message
    pin: Problem = next(p for p in caught.value.problems if p.code is Code.FIX)
    assert "fixada no professor 'A'" in pin.problem
    assert pin.fix
    assert [(t.sheet, t.line) for t in pin.targets][1] == (Sheet.PROFESSORS, data.csv_line(A))
    assert pin.targets[0].sheet is Sheet.CLASSES


def test_a_blamed_pin_is_the_editor_class_carrying_its_target_line() -> None:
    """The editor finds a FIX problem's class by its /edit/context line.

    The classes are out of key order so a context sorted by key would fail.
    """
    data = make_data(
        profs=[professor("A", min_load=(4, 0)), professor("B", min_load=(4, 0)),
               professor("C")],
        discs=[discipline("DA", hours=4), discipline("DB", hours=4)],
        classes=[klass("DB", number=1), klass("DA", number=2), klass("DA", number=1)],
        eligibility={"A": ["DA"], "B": ["DA"], "C": ["DB"]},
    )
    A: int = data.prof_to_id["A"]
    model = PDTFModel(data, ExecutionLogger(), {
        class_id(data, "DA", 2): A, class_id(data, "DA", 1): A,
    })
    model.build()

    with pytest.raises(ModelInfeasibleError) as caught:
        model.solve(SETTINGS)

    by_line: dict[int, dict[str, Any]] = {
        c["line"]: c for c in edit_context(data)["classes"]
    }
    blamed: set[tuple[int, str, int]] = set()
    for problem in caught.value.problems:
        if problem.code is not Code.FIX:
            continue
        target = next(t for t in problem.targets if t.sheet is Sheet.CLASSES)
        assert target.line is not None
        named: dict[str, Any] = by_line[target.line]
        blamed.add((named["semester"], named["discipline"], named["number"]))
    assert blamed == {(1, "DA", 2), (1, "DA", 1)}


@pytest.fixture
def stub_redis(monkeypatch: pytest.MonkeyPatch) -> StubRedis:
    client = StubRedis()
    monkeypatch.setattr(api, "redis_client", client)
    return client


def queue(data: Data, fixed: UploadFile | None) -> tuple[dict[str, Any], BackgroundTasks]:
    """Calls /solve the way FastAPI would, every query parameter spelled out."""
    tasks = BackgroundTasks()
    payload: dict[str, Any] = asyncio.run(api.solve(
        background_tasks=tasks, data=data,
        max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=5.0, max_time_obj4=1.0,
        solver_debug_mode=False, relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False, fixed=fixed,
    ))
    return payload, tasks


def upload(rows: bytes) -> UploadFile:
    return UploadFile(
        io.BytesIO(b"Semestre,Disciplina,Turma,Professor atribu\xc3\xaddo\n" + rows),
        filename="turmas fixadas.csv",
    )


def test_a_bad_pin_is_refused_before_the_job_is_queued(stub_redis: StubRedis) -> None:
    before: int = api.job_admission.admitted

    with pytest.raises(DataValidationError) as caught:
        queue(preferring_data(), upload(b"1,DA,3,B\n"))

    assert [problem.code for problem in caught.value.problems] == [Code.PRE]
    assert api.job_admission.admitted == before
    assert not stub_redis.store


def test_a_pinned_solve_returns_the_pin_in_its_solution(stub_redis: StubRedis) -> None:
    payload, tasks = queue(preferring_data(), upload(b"1,DA,1,B\n"))
    for task in tasks.tasks:
        task.func(*task.args, **task.kwargs)

    record: dict[str, Any] = json.loads(stub_redis.store[job_key(payload["job_id"])])
    assert record["status"] == "COMPLETED"
    assert "1,DA,1,B" in record["data"]["solution"]["content"]


def test_a_solve_without_pins_is_queued_with_none(stub_redis: StubRedis) -> None:
    payload, tasks = queue(preferring_data(), None)
    for task in tasks.tasks:
        task.func(*task.args, **task.kwargs)

    record: dict[str, Any] = json.loads(stub_redis.store[job_key(payload["job_id"])])
    assert record["status"] == "COMPLETED"
    assert "1,DA,1,B" not in record["data"]["solution"]["content"]
