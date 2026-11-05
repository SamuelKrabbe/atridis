"""Testes de W_cp, montado em Data._build_params.

Um peso errado não gera erro, só outra solução "ótima", então cada regra da
precedência tem seu próprio teste.
"""
import pytest

from src.data import Data
from src.data.constants import Constants
from tests.builders import discipline, klass, make_data, preference, professor


def weight(data: Data, disc_alias: str, prof_alias: str, *, semester: int = 1,
           number: int = 1) -> int:
    class_id: int = data.class_to_id[
        (number, data.disc_to_id[disc_alias], semester)
    ]
    return data.W_cp[(class_id, data.prof_to_id[prof_alias])]


def test_inactive_professor_gets_zero_even_when_eligible_and_preferring() -> None:
    """Inatividade vem antes de tudo, inclusive preferência e elegibilidade."""
    data: Data = make_data(
        profs=[professor("A", active=(0, 1)), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=10)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "A") == Constants.WEIGHT_ZERO
    assert weight(data, "DA", "B") == 1


def test_preassigned_class_is_exclusive_to_its_professor() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="A")],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "A") == Constants.WEIGHT_PREASSIGNED
    assert weight(data, "DA", "B") == Constants.WEIGHT_ZERO


def test_preassignment_outranks_another_professors_preference() -> None:
    """B pediu a turma com o peso máximo, mas ela já tem dono."""
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", preassigned="A")],
        prefs=[preference("B", "DA", value=10)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "B") == Constants.WEIGHT_ZERO


@pytest.mark.parametrize(
    ("stated", "expected"),
    [
        (10, 10),
        # Abaixo de WEIGHT_MIN_PREF valeria menos que o peso da turma irmã,
        # que o professor nem pediu.
        (1, Constants.WEIGHT_MIN_PREF),
    ],
)
def test_stated_preference_is_used_and_floored(stated: int, expected: int) -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=stated)],
        eligibility={"A": ["DA"], "B": ["DA"]},
    )

    assert weight(data, "DA", "A") == expected


def test_preference_applies_even_when_the_professor_is_not_eligible() -> None:
    """Com preferência, E_pd nem é consultado: o professor pode receber uma
    disciplina para a qual não foi marcado elegível.
    """
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        prefs=[preference("A", "DA", value=7)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A") == 7


def test_sibling_class_of_same_discipline_gets_the_nudge() -> None:
    """Preferir a turma 1 indica disposição para a disciplina, então a turma 2
    também recebe peso.
    """
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", number=1), klass("DA", number=2)],
        prefs=[preference("A", "DA", number=1, value=9)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A", number=1) == 9
    assert weight(data, "DA", "A", number=2) == Constants.WEIGHT_MIN_PREF


def test_nudge_crosses_semesters() -> None:
    """A formulação vale para turma irmã de qualquer semestre."""
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", semester=1), klass("DA", semester=2)],
        prefs=[preference("A", "DA", semester=1, value=9)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A", semester=2) == Constants.WEIGHT_MIN_PREF


def test_nudge_does_not_reach_a_semester_the_professor_is_inactive_in() -> None:
    """A inatividade continua vindo antes."""
    data: Data = make_data(
        profs=[professor("A", active=(1, 0)), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA", semester=1), klass("DA", semester=2)],
        prefs=[preference("A", "DA", semester=1, value=9)],
        eligibility={"B": ["DA"]},
    )

    assert weight(data, "DA", "A", semester=2) == Constants.WEIGHT_ZERO


def test_nudge_does_not_cross_disciplines() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA"), discipline("DB")],
        classes=[klass("DA"), klass("DB")],
        prefs=[preference("A", "DA", value=9)],
        eligibility={"B": ["DA", "DB"]},
    )

    assert weight(data, "DB", "A") == Constants.WEIGHT_ZERO


def test_eligibility_is_the_fallback_and_ineligibility_is_zero() -> None:
    data: Data = make_data(
        profs=[professor("A"), professor("B")],
        discs=[discipline("DA")],
        classes=[klass("DA")],
        eligibility={"A": ["DA"]},
    )

    assert weight(data, "DA", "A") == 1
    assert weight(data, "DA", "B") == Constants.WEIGHT_ZERO
