"""Testes dos vazios e das categorias da tabela por professor.

Professor inativo nos dois semestres fica sem N_p e W_p; sem carga mínima nem
pré-atribuição, fica sem W_p. A tabela mostra vazio, não zero.
"""
import pandas as pd

from src.config import build_solve_settings
from src.data import Data
from src.model import PDTFModel, SolutionEvaluator, SolutionReporter
from src.utils.logger import ExecutionLogger
from tests.builders import discipline, klass, make_data, preference, professor

N_COLUMN = "Disciplinas diferentes (N_p)"
W_COLUMN = "Peso anual médio (W_p)"


def solved_model() -> PDTFModel:
    """Instância resolvida com um professor de cada caso da tabela."""
    profs = [
        professor("A", min_load=(4, 4)),
        professor("B", min_load=(4, 4)),
        # Sem carga mínima, mas a pré-atribuição garante uma turma para W_p.
        professor("PRE", min_load=(0, 0)),
        # Sem carga mínima e sem pré-atribuição: W_p dividiria por zero.
        professor("FREE", category=" v", min_load=(0, 0)),
        professor("IDLE", active=(0, 0), min_load=(0, 0)),
    ]
    discs = [discipline(alias, hours=4) for alias in ("DA", "DB", "DC")]
    classes = [
        klass(disc, semester=semester, number=1)
        for disc in ("DA", "DB")
        for semester in (1, 2)
    ] + [klass("DC", semester=1, number=1, preassigned="PRE")]
    prefs = [
        preference(prof, disc, semester=semester, value=5)
        for prof, disc in (("A", "DA"), ("B", "DB"))
        for semester in (1, 2)
    ]
    data = make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        prefs=prefs,
        eligibility={alias: ["DA", "DB"] for alias in ("A", "B")},
    )
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    model.solve(build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    ))
    return model


def report() -> pd.DataFrame:
    return SolutionReporter(solved_model()).get_profs_results_df().set_index("Professor")


def test_each_row_names_the_professors_category_as_compared() -> None:
    """Os gráficos usam a categoria para omitir as que a execução excluiu."""
    table = report()

    assert table.loc["A", "Categoria"] == "Q"
    assert table.loc["FREE", "Categoria"] == "V"


def test_the_comparison_names_each_professors_category_once() -> None:
    model = solved_model()
    solution = SolutionReporter(model).get_assignments_df()

    table = SolutionEvaluator(model.data, ExecutionLogger()).compare_solutions(
        {"first": solution, "second": solution}
    )["professors_comparison"]

    assert list(table.columns[:2]) == ["Professor", "Categoria"]
    assert table.set_index("Professor").loc["FREE", "Categoria"] == "V"


def test_a_professor_active_in_neither_semester_reports_neither_value() -> None:
    row = report().loc["IDLE"]

    assert pd.isna(row[N_COLUMN])
    assert pd.isna(row[W_COLUMN])


def test_a_professor_held_by_a_preassignment_alone_reports_both() -> None:
    """A turma pré-atribuída é forçada, então W_p divide por um; N_p exclui
    pré-atribuídas e fica em zero.
    """
    row = report().loc["PRE"]

    assert row[N_COLUMN] == 0
    assert row[W_COLUMN] == 10


def test_a_professor_guaranteed_no_class_reports_disciplines_but_no_weight() -> None:
    row = report().loc["FREE"]

    assert row[N_COLUMN] == 0
    assert pd.isna(row[W_COLUMN])


def test_an_ordinary_professor_reports_both() -> None:
    row = report().loc["A"]

    assert row[N_COLUMN] > 0
    assert row[W_COLUMN] > 0


def test_the_discipline_count_stays_whole_beside_a_blank() -> None:
    """Um vazio converteria a coluna em float, imprimindo "1.0"."""
    csv: str = report().reset_index().to_csv(index=False)

    assert ",1," in csv
    assert ",1.0," not in csv


def test_the_global_results_open_with_the_default_limits() -> None:
    """Um relatório salvo precisa dizer que configuração o produziu."""
    table = SolutionReporter(solved_model()).get_global_result_metrics_df()
    names: list[str] = list(table["Métrica"])

    assert names[:5] == [
        "Carga horária excedente máxima (TO)", "Desbalanceamento máximo (Δ)",
        "Repetição máxima de disciplina por ano (DR)",
        "Repetição máxima de turmas de PDS por semestre (PDS)",
        "Fator de relaxação obj 1 [%]",
    ]
    assert list(table["Valor"][:4]) == [100, 8, 2, 2]


PRE_COLUMN = "Disciplinas pré-atribuídas (pre_p)"
PDS_COLUMN = "Leciona PDS (PDS_p)"


def solve(data: Data) -> pd.DataFrame:
    model = PDTFModel(data, ExecutionLogger())
    model.build()
    model.solve(build_solve_settings(
        max_time_obj1=5.0, max_time_obj2=1.0, max_time_obj3=5.0, max_time_obj4=1.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    ))
    return SolutionReporter(model).get_profs_results_df().set_index("Professor")


def test_a_preassigned_discipline_is_reported_beside_the_count_that_leaves_it_out() -> None:
    table = report()

    assert table.loc["PRE", PRE_COLUMN] == 1
    assert table.loc["A", PRE_COLUMN] == 0


def test_the_comparison_lists_the_added_disciplines_per_solution() -> None:
    """Quais delas N_p já conta depende da solução."""
    model = solved_model()
    solution = SolutionReporter(model).get_assignments_df()

    table = SolutionEvaluator(model.data, ExecutionLogger()).compare_solutions(
        {"first": solution, "second": solution}
    )["professors_comparison"].set_index("Professor")

    assert table.loc["PRE", "Pré-atribuídas [first]"] == 1
    assert table.loc["PRE", "Pré-atribuídas [second]"] == 1
    assert table.loc["PRE", "PDS [first]"] == 0


def test_a_preassigned_discipline_also_taught_freely_is_counted_once() -> None:
    """PRE tem uma turma de DA e é o único que pode levar a outra."""
    data = make_data(
        profs=[professor("PRE", min_load=(0, 0)), professor("A", min_load=(0, 0))],
        discs=[discipline("DA", hours=4), discipline("DB", hours=4)],
        classes=[
            klass("DA", semester=1, number=1, preassigned="PRE"),
            klass("DA", semester=2, number=1),
            klass("DB", semester=1, number=1),
        ],
        eligibility={"PRE": ["DA"], "A": ["DB"]},
    )
    row = solve(data).loc["PRE"]

    assert row[N_COLUMN] == 1
    assert row[PRE_COLUMN] == 0


def test_pds_is_counted_by_its_own_column_whether_preassigned_or_not() -> None:
    """N_p e pre_p deixam PDS de fora, então só PDS_p o devolve, uma vez."""
    data = make_data(
        profs=[professor("PRE", min_load=(0, 0)), professor("A", min_load=(0, 0))],
        discs=[discipline(alias, hours=4) for alias in ("PDS1", "PDS2", "DA")],
        classes=[
            klass("PDS1", semester=1, number=1, preassigned="PRE"),
            klass("PDS2", semester=2, number=1, preassigned="PRE"),
            klass("DA", semester=1, number=1, preassigned="PRE"),
            klass("DA", semester=2, number=1),
        ],
        eligibility={"A": ["DA"]},
    )

    table = solve(data)

    assert table.loc["PRE", PRE_COLUMN] == 1
    assert table.loc["PRE", PDS_COLUMN] == 1
    assert table.loc["A", PDS_COLUMN] == 0
