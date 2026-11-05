"""Tripwire: the solution editor's formulas against the Python pipeline

The editor (ui/src/utils/edit/, TypeScript) recomputes loads, W_p, N_p, R3-R7
and the four objectives in the browser from the dictionary edit_context() hands
it, so every rule exists twice. reference() below is a third copy, in Python,
of exactly what the editor computes from that dictionary and an assignment, and
nothing else. These tests hold it equal to what the real pipeline reports
(SolutionReporter, SolutionChecker, SolutionEvaluator) for the solver's own
solution and for deterministic perturbations of it.

When one fails, the model, reporter or checker has changed. Update
ui/src/utils/edit/* (stats.ts above all) and reference() to match. The UI's
runtime consistency check (utils/edit/consistency.ts) is the client-side
counterpart: it compares the browser's figures with the server's on a loaded
solution. Both must change together.
"""
import functools
import json
import random
import re
from collections import Counter
from collections.abc import Hashable
from typing import Any

import pandas as pd

from src.config import build_solve_settings
from src.data import Data
from src.edit import edit_context
from src.model import PDTFModel, SolutionEvaluator, SolutionReporter
from src.model.checker import SolutionChecker
from src.utils.logger import ExecutionLogger
from src.utils.problems import Problem
from tests.builders import discipline, klass, make_data, preference, professor

TWIN_HINT = (
    "The editor's TypeScript twin (ui/src/utils/edit/, stats.ts above all) and "
    "reference() in tests/test_edit_formulas.py recompute this on their own. If the "
    "model, reporter or checker changed on purpose, update both to match."
)

RULES = ("R3", "R4", "R5", "R6", "R7")

Violation = tuple[str, str, Hashable]


def reference(ctx: dict[str, Any], assignment: dict[int, str]) -> dict[str, Any]:
    """What the editor shows for an assignment, from the context alone.

    Args:
        ctx: The edit_context() dictionary, as the browser receives it
        assignment: Position in ctx["classes"] -> professor alias

    Returns:
        "professors": alias -> loads, W_p, N, pre, pds, N cell, TO, delta and
        violations as (rule, alias, semester or discipline or None); and the
        four objectives as the reports round them
    """
    semesters: list[int] = ctx["semesters"]
    scale: int = ctx["scale"]
    held: dict[str, list[dict[str, Any]]] = {p["alias"]: [] for p in ctx["professors"]}
    for index, alias in assignment.items():
        held[alias].append(ctx["classes"][index])

    professors: dict[str, dict[str, Any]] = {}
    for p in ctx["professors"]:
        classes: list[dict[str, Any]] = held[p["alias"]]
        alias: str = p["alias"]
        stl: dict[int, int] = {s: 0 for s in semesters}
        pds_by_semester: dict[int, int] = {s: 0 for s in semesters}
        repetition: Counter[str] = Counter()
        free: set[str] = set()
        preassigned: set[str] = set()
        weight_sum: int = 0
        for c in classes:
            stl[c["semester"]] += c["hours"]
            weight_sum += c["weights"].get(alias, 0)
            if c["pds"]:
                pds_by_semester[c["semester"]] += 1
                continue
            repetition[c["discipline"]] += 1
            (preassigned if c["preassigned"] else free).add(c["discipline"])

        atl: int = sum(stl.values())
        annual_min: int = sum(p["min_load"])
        delta: int = abs(stl[semesters[0]] - stl[semesters[1]])

        violations: list[Violation] = []
        if atl < annual_min:
            violations.append(("R3", alias, None))
        if atl - annual_min > p["max_overload"]:
            violations.append(("R4", alias, None))
        if p["active"][0] and p["active"][1] and delta > p["max_imbalance"]:
            violations.append(("R5", alias, None))
        for s in semesters:
            if pds_by_semester[s] > ctx["max_pds"]:
                violations.append(("R6", alias, s))
        for disc, count in repetition.items():
            if count > p["max_repetition"]:
                violations.append(("R7", alias, disc))

        w_scaled: int | None = (
            (scale * weight_sum) // len(classes)
            if p["guaranteed_class"] and classes else None
        )
        n: int | None = len(free) if any(p["active"]) else None
        pre: int = len(preassigned - free)
        pds: bool = any(pds_by_semester.values())
        professors[alias] = {
            "stl": stl,
            "atl": atl,
            "to": atl - annual_min,
            "delta": delta,
            "w_scaled": w_scaled,
            "W": None if w_scaled is None else w_scaled / scale,
            "N": n,
            "pre": pre,
            "pds": pds,
            "n_cell": None if n is None else n_cell(n, pre, pds),
            "violations": violations,
        }

    optimized: list[str] = [p["alias"] for p in ctx["professors"] if p["in_objectives"]]
    scaled: list[int] = [professors[a]["w_scaled"] or 0 for a in optimized]
    counts: list[int] = [professors[a]["N"] or 0 for a in optimized]
    return {
        "professors": professors,
        "objectives": {
            "1": round(sum(scaled) / (scale * len(optimized)), 2),
            "2": round(min(scaled) / scale, 2),
            "3": round(sum(counts) / len(optimized), 2),
            "4": max(counts),
        },
    }


def n_cell(n: int, pre: int, pds: bool) -> str:
    """The discipline count the way the UI writes it: "3", "3 + 1 + PDS"."""
    return " + ".join([str(n), *([str(pre)] if pre else []), *(["PDS"] if pds else [])])


def violations_of(ref: dict[str, Any]) -> list[Violation]:
    return [v for p in ref["professors"].values() for v in p["violations"]]


def check_equal(what: str, python: Any, ref: Any) -> None:
    assert python == ref, (
        f"{what}: the Python pipeline gives {python!r}, the editor's formula gives {ref!r}. "
        f"{TWIN_HINT}"
    )


def small_data() -> Data:
    """Every kind of professor and class the editor's formulas distinguish.

    A and B are bound tightly (overload 4, A also imbalance 4), B may teach a
    discipline once, C holds the preassigned DC and DF classes (DC also has a
    free class in semester 2, DF none), D is a substitute (outside the
    objectives), E has no guaranteed class (no W_p), F is idle all year and G
    only teaches in semester 1. PDS1 and PDS2 are capped at one class per
    semester.
    """
    profs = [
        professor("A", min_load=(8, 8), max_TO=4, max_DELTA=4, max_DR=2),
        professor("B", min_load=(4, 4), max_TO=4, max_DR=1),
        professor("C", min_load=(4, 4)),
        professor("D", category="S", min_load=(4, 0)),
        professor("E"),
        professor("F", active=(0, 0)),
        professor("G", active=(1, 0), min_load=(4, 0)),
    ]
    discs = [discipline(alias) for alias in ("DA", "DB", "DC", "DD", "DE", "DF")] + [
        discipline("PDS1", hours=2), discipline("PDS2", hours=2),
    ]
    classes = [
        klass("DA", semester=1, number=1),
        klass("DA", semester=1, number=2),
        klass("DB", semester=1),
        klass("DC", semester=1, preassigned="C"),
        klass("DD", semester=1),
        klass("DE", semester=1),
        klass("DF", semester=1, preassigned="C"),
        klass("PDS1", semester=1),
        klass("PDS2", semester=1),
        klass("DA", semester=2),
        klass("DB", semester=2, number=1),
        klass("DB", semester=2, number=2),
        klass("DC", semester=2),
        klass("DD", semester=2),
        klass("DE", semester=2),
        klass("PDS1", semester=2),
    ]
    prefs = [
        preference("A", "DA", semester=1, number=1, value=5),
        preference("A", "DA", semester=2, number=1, value=3),
        preference("A", "DD", semester=1, number=1, value=7),
        preference("B", "DB", semester=1, number=1, value=4),
        preference("B", "DB", semester=2, number=1, value=6),
        preference("C", "DC", semester=2, number=1, value=9),
        preference("C", "PDS1", semester=1, number=1, value=2),
        preference("G", "DD", semester=1, number=1, value=8),
        preference("G", "DB", semester=1, number=1, value=3),
        preference("E", "DE", semester=2, number=1, value=5),
    ]
    everything = ["DA", "DB", "DC", "DD", "DE", "DF"]
    return make_data(
        profs=profs,
        discs=discs,
        classes=classes,
        prefs=prefs,
        eligibility={
            "A": [*everything, "PDS1", "PDS2"],
            "B": everything,
            "C": [*everything, "PDS1", "PDS2"],
            "D": everything,
            "E": [*everything, "PDS1", "PDS2"],
            "F": everything,
            "G": ["DA", "DB", "DD"],
        },
        max_PDS=1,
    )


@functools.cache
def solved() -> PDTFModel:
    model = PDTFModel(small_data(), ExecutionLogger())
    model.build()
    model.solve(build_solve_settings(
        max_time_obj1=8.0, max_time_obj2=2.0, max_time_obj3=8.0, max_time_obj4=2.0,
        solver_debug_mode=False,
        relax_obj1=1.0, relax_obj2=1.0, relax_obj3=0,
        no_time_limit=False,
    ))
    return model


@functools.cache
def context() -> dict[str, Any]:
    """The context as the browser receives it, after JSON encoding."""
    ctx: dict[str, Any] = json.loads(json.dumps(edit_context(small_data())))
    return ctx


def assignment_of(frame: pd.DataFrame) -> dict[int, str]:
    """A solution frame, read by position, as context position -> alias."""
    position: dict[tuple[int, str, int], int] = {
        (c["semester"], c["discipline"], c["number"]): i
        for i, c in enumerate(context()["classes"])
    }
    return {
        position[int(row.iloc[0]), str(row.iloc[1]), int(row.iloc[2])]: str(row.iloc[3])
        for _, row in frame.iterrows()
    }


def frame_of(assignment: dict[int, str]) -> pd.DataFrame:
    """The inverse of assignment_of(), as an upload parses."""
    classes: list[dict[str, Any]] = context()["classes"]
    return pd.DataFrame(
        [
            (classes[i]["semester"], classes[i]["discipline"], classes[i]["number"], alias)
            for i, alias in sorted(assignment.items())
        ],
        columns=pd.Index(range(4)),
    )


def solver_assignment() -> dict[int, str]:
    return assignment_of(SolutionReporter(solved()).get_assignments_df())


def compare_with_report(
    ref: dict[str, Any], profs_table: pd.DataFrame, objectives: dict[str, Any]
) -> None:
    table: pd.DataFrame = profs_table.set_index("Professor")
    for alias, shown in ref["professors"].items():
        row: pd.Series = table.loc[alias]
        for s in (1, 2):
            check_equal(
                f"{alias}: load in semester {s}",
                int(row[f"Carga horária atribuída — semestre {s} (STL_p{s})"]),
                shown["stl"][s],
            )
        check_equal(
            f"{alias}: mean load", float(row["Carga horária atribuída — média"]), shown["atl"] / 2
        )
        check_equal(f"{alias}: TO_p", int(row["Carga horária excedente (TO_p)"]), shown["to"])
        check_equal(f"{alias}: delta", int(row["Desbalanceamento (Δ_p)"]), shown["delta"])

        w: Any = row["Peso anual médio (W_p)"]
        check_equal(f"{alias}: W_p", None if pd.isna(w) else float(w), shown["W"])

        n: Any = row["Disciplinas diferentes (N_p)"]
        pre: int = int(row["Disciplinas pré-atribuídas (pre_p)"])
        pds: bool = bool(row["Leciona PDS (PDS_p)"])
        check_equal(f"{alias}: N_p", None if pd.isna(n) else int(n), shown["N"])
        check_equal(f"{alias}: pre_p", pre, shown["pre"])
        check_equal(f"{alias}: PDS_p", pds, shown["pds"])
        check_equal(
            f"{alias}: N + PRE + PDS cell",
            None if pd.isna(n) else n_cell(int(n), pre, pds),
            shown["n_cell"],
        )

    for key, value in ref["objectives"].items():
        check_equal(f"objective {key}", objectives[f"result_obj_{key}"], value)


def test_the_solvers_own_solution_reads_the_same_in_the_editor() -> None:
    model: PDTFModel = solved()

    ref: dict[str, Any] = reference(context(), solver_assignment())

    compare_with_report(
        ref, SolutionReporter(model).get_profs_results_df(), model.metrics
    )
    check_equal("R3-R7 violations of the solver's solution", violations_of(ref), [])


def alias_of(data: Data, problem: Problem) -> str:
    """The professor a rule problem names, by the Professors row it targets."""
    line_to_alias: dict[int, str] = {
        Data.csv_line(i): data.id_to_prof[i] for i in data.profs.index
    }
    line: int | None = problem.targets[0].line
    assert line is not None, f"{problem.code.name} targets a whole sheet"
    return line_to_alias[line]


def checker_violations(data: Data, problems: list[Problem]) -> Counter[Violation]:
    """The checker's problems as reference() writes violations."""
    for problem in problems:
        assert problem.code.name in RULES, f"unexpected {problem.code.name}: {problem.problem}"
    return Counter(
        (p.code.name, alias_of(data, p), detail(p)) for p in problems
    )


def detail(problem: Problem) -> Hashable:
    """The semester of an R6 or the discipline of an R7, read from its prose."""
    if problem.code.name == "R6":
        found = re.search(r"semestre (\d+)", problem.problem)
    elif problem.code.name == "R7":
        found = re.search(r"turmas de '([^']+)'", problem.problem)
    else:
        return None
    assert found, (
        f"{problem.code.name} no longer names its semester or discipline in "
        f"{problem.problem!r}. {TWIN_HINT}"
    )
    return int(found.group(1)) if problem.code.name == "R6" else found.group(1)


def perturbations() -> list[dict[int, str]]:
    """Every single move of one class to another professor with W_cp > 0, then
    seeded chains of two to four moves."""
    base: dict[int, str] = solver_assignment()
    classes: list[dict[str, Any]] = context()["classes"]
    moves: list[tuple[int, str]] = [
        (i, alias)
        for i, c in enumerate(classes)
        for alias in sorted(c["weights"])
        if alias != base[i]
    ]
    rng = random.Random(20261030)
    assignments: list[dict[int, str]] = [{**base, i: alias} for i, alias in moves]
    for _ in range(150):
        chain: dict[int, str] = dict(base)
        for i, alias in rng.sample(moves, rng.randint(2, 4)):
            chain[i] = alias
        assignments.append(chain)
    return assignments


def test_the_editor_flags_the_rules_the_checker_flags() -> None:
    data: Data = small_data()
    checker = SolutionChecker(data)
    seen: set[str] = set()

    for assignment in perturbations():
        ref: dict[str, Any] = reference(context(), assignment)

        check_equal(
            f"R3-R7 (rule, professor, semester or discipline) for {sorted(assignment.items())}",
            checker_violations(data, checker.check(frame_of(assignment))),
            Counter(violations_of(ref)),
        )
        seen.update(code for code, _, _ in violations_of(ref))

    # A perturbation set that never breaks a rule would let that rule drift.
    assert seen == set(RULES), f"perturbations never break {sorted(set(RULES) - seen)}"


def test_the_objectives_of_a_legal_edit_are_the_evaluators() -> None:
    data: Data = small_data()
    checker = SolutionChecker(data)
    legal: list[dict[int, str]] = [
        a for a in perturbations()
        if not violations_of(reference(context(), a))
    ]
    assert legal, "no perturbation is legal, so the evaluator is never compared"
    # Many moves land on the same figures; the evaluator solves once per shape.
    distinct: dict[str, dict[int, str]] = {}
    for assignment in legal:
        ref = reference(context(), assignment)
        shape: str = json.dumps(ref["objectives"]) + str(
            [p["n_cell"] for p in ref["professors"].values()]
        )
        distinct.setdefault(shape, assignment)

    for assignment in list(distinct.values())[:12]:
        assert checker.check(frame_of(assignment)) == []
        evaluator = SolutionEvaluator(data, ExecutionLogger())
        metrics: dict[str, Any] = evaluator.evaluate_solution(frame_of(assignment))
        assert evaluator.last_eval_model is not None
        table: pd.DataFrame = SolutionReporter(
            evaluator.last_eval_model, staged=False
        ).get_profs_results_df()

        compare_with_report(reference(context(), assignment), table, metrics)


def test_the_instance_exercises_each_term_of_the_editor() -> None:
    # A fixture that loses a case would let that formula drift unnoticed.
    ref: dict[str, Any] = reference(context(), solver_assignment())
    shown = ref["professors"]

    assert shown["E"]["W"] is None and shown["F"]["N"] is None
    assert any(p["pre"] for p in shown.values())
    assert any(p["pds"] for p in shown.values())
    assert any(p["w_scaled"] % context()["scale"] for p in shown.values() if p["W"] is not None)
    assert not {p["alias"]: p for p in context()["professors"]}["D"]["in_objectives"]
