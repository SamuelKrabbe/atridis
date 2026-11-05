"""O que N_p deixa fora da contagem de disciplinas.

Turma pré-atribuída é fixa: contá-la deixaria o piso de um professor definir
N_max e impediria o objetivo 4 de melhorar os demais. Turma de PDS fica fora
pela definição de N_p na formulação.
"""
from src.config import build_solve_settings
from src.model import PDTFModel
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, professor


def solved_model() -> PDTFModel:
    """PRE tem duas disciplinas pré-atribuídas e precisa de mais duas turmas."""
    profs = [
        professor("PRE", min_load=(8, 8)),
        professor("A", min_load=(8, 8)),
    ]
    discs = [discipline(alias, hours=4) for alias in ("DP1", "DP2", "DA", "DB")]
    classes = [
        klass("DP1", semester=1, number=1, preassigned="PRE"),
        klass("DP2", semester=1, number=1, preassigned="PRE"),
        klass("DA", semester=1, number=1),
        klass("DA", semester=1, number=2),
        klass("DA", semester=2, number=1),
        klass("DA", semester=2, number=2),
        klass("DB", semester=2, number=1),
        klass("DB", semester=2, number=2),
    ]
    data = make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        eligibility={alias: ["DA", "DB"] for alias in ("PRE", "A")},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    model.solve(build_solve_settings(
        max_time_obj1=5.0, max_time_obj2=5.0, max_time_obj3=5.0, max_time_obj4=5.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    ))
    return model


def test_preassigned_classes_add_nothing_to_a_professors_count() -> None:
    model = solved_model()
    PRE: int = model.data.prof_to_id["PRE"]

    assert model.solver.value(model.N_p[PRE]) == 1


def test_the_maximum_follows_the_professors_still_open_to_improvement() -> None:
    """Contar DP1 e DP2 poria PRE em 3, qualquer que fosse o resto."""
    model = solved_model()

    assert model.solver.value(model.N_max) == 2


def test_pds_classes_add_nothing_to_a_professors_count() -> None:
    """PDS já é limitada por R6, e a formulação a deixa fora de N_p."""
    profs = [professor("A", min_load=(8, 8))]
    discs = [discipline(alias, hours=4) for alias in ("PDS1", "PDS2", "DA")]
    classes = [
        klass("PDS1", semester=1, number=1),
        klass("DA", semester=1, number=1),
        klass("PDS2", semester=2, number=1),
        klass("DA", semester=2, number=1),
    ]
    data = make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        eligibility={"A": ["PDS1", "PDS2", "DA"]},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    model.solve(build_solve_settings(
        max_time_obj1=5.0, max_time_obj2=5.0, max_time_obj3=5.0, max_time_obj4=5.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    ))

    assert model.solver.value(model.N_p[data.prof_to_id["A"]]) == 1
