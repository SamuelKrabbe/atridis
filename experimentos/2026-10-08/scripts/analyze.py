"""Builds the result tables of the experiment from the saved runs.

Reads runs/*/status.json, runs/*/meta.json and the 5.2 comparison, and writes
tabelas.md (pt-BR, ready for the monografia) and runs.csv (one row per run).
Standard library only.
"""
import csv
import io
import json
import random
import statistics
from collections import Counter
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT.parents[1] / "api" / "data" / "default"
PREFIX = "Input data 2026 Anonimizado - "

OBJECTIVES = (
    ("Satisfação global", "max"),
    ("Equilíbrio da satisfação", "max"),
    ("Fragmentação global", "min"),
    ("Equilíbrio da fragmentação", "min"),
)
# The 5.3 repetitions, one group per duration, keyed by run-id prefix
DURATIONS = (("S", "2 minutos"), ("M", "6 minutos"), ("L", "15 minutos"))
# Equal-budget pairings: one longer run against the best of n shorter ones
EQUAL_BUDGET = (("M", "S", 3), ("L", "S", 7), ("L", "M", 2))
PERMUTATIONS = 20000


def metric_table(content: str) -> dict[str, str]:
    """Reads a two-column "Métrica,Valor" report into a dict."""
    return {row["Métrica"]: row["Valor"] for row in csv.DictReader(io.StringIO(content))}


def load_run(run_dir: Path) -> dict | None:
    status_path = run_dir / "status.json"
    if not status_path.exists():
        return None
    status = json.loads(status_path.read_text())
    if status["status"] != "COMPLETED":
        return None
    meta = json.loads((run_dir / "meta.json").read_text())
    data = status["data"]
    glob = metric_table(data["reports"]["global_results"])
    times = metric_table(data["reports"]["execution_time_results"])
    run = {
        "id": run_dir.name,
        "budget": sum(meta["budgets"]),
        "budgets": "/".join(f"{b:g}" for b in meta["budgets"]),
        "started": meta["startedAt"],
        "wall_s": meta["wallSeconds"],
        "status": data["status"],
        "solver_s": float(times["Tempo total do otimizador (interno) [s]"]),
    }
    for k, (name, _) in enumerate(OBJECTIVES, start=1):
        run[f"final{k}"] = float(glob[f"Valor final obj {k} ({name})"])
        run[f"stage{k}"] = float(glob[f"Valor da etapa obj {k} ({name})"])
        run[f"bound{k}"] = float(glob[f"Limite obj {k} ({name})"])
        run[f"gap{k}"] = float(glob[f"Gap relativo obj {k} ({name}) [% do limite]"])
        run[f"status{k}"] = glob[f"Status obj {k} ({name})"]
        run[f"time{k}"] = float(times[f"Tempo de execução obj {k} [s]"])
        run[f"solutions{k}"] = (data.get("stage_solutions") or {}).get(str(k))
    # The reported means keep 2 decimals, which can tie runs whose sums differ.
    # Ranking reads the per-professor values instead: W_p is set exactly on
    # P_atrib, and P_otm drops the excluded categories from it.
    excluded = set(data.get("excluded_categories") or [])
    profs = csv.DictReader(io.StringIO(data["reports"]["professors_results"]))
    optimized = [
        p for p in profs
        if p["Peso anual médio (W_p)"] and p["Categoria"].strip().upper() not in excluded
    ]
    run["exact1"] = statistics.mean(float(p["Peso anual médio (W_p)"]) for p in optimized)
    run["exact3"] = statistics.mean(int(p["Disciplinas diferentes (N_p)"]) for p in optimized)
    run["n_otm"] = len(optimized)
    if abs(run["exact1"] - run["final1"]) > 0.0051 or abs(run["exact3"] - run["final3"]) > 0.0051:
        raise ValueError(f"{run['id']}: per-professor means disagree with the report")
    return run


def lex_key(values: list[float]) -> tuple[float, ...]:
    """Sort key under which the lexicographically best solution is largest."""
    return tuple(v if sense == "max" else -v for v, (_, sense) in zip(values, OBJECTIVES))


def finals(run: dict) -> list[float]:
    return [run[f"final{k}"] for k in range(1, 5)]


def exact(run: dict) -> list[float]:
    """The final values with objectives 1 and 3 unrounded, for ranking only"""
    return [run["exact1"], run["final2"], run["exact3"], run["final4"]]


def num(value: float, places: int = 2) -> str:
    text = f"{value:.{places}f}".rstrip("0").rstrip(".") if places else f"{value:.0f}"
    return text.replace(".", ",")


def md_table(header: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(row) + " |" for row in rows]
    return "\n".join(lines)


def instance_stats() -> list[list[str]]:
    def rows(sheet: str) -> list[dict]:
        with open(DATA_DIR / f"{PREFIX}{sheet}.csv", encoding="utf-8") as f:
            return list(csv.DictReader(f))

    professors = rows("professors")
    disciplines = rows("disciplines")
    classes = rows("classes")
    preferences = rows("preferences")
    with open(DATA_DIR / f"{PREFIX}eligibility.csv", encoding="utf-8") as f:
        matrix = list(csv.reader(f))

    by_category = Counter(p["Categoria"].strip().upper() for p in professors)
    excluded = sum(by_category[c] for c in ("S", "V", "E"))
    hours = {d["Abreviação"]: float(d["CH"]) for d in disciplines}
    per_semester = Counter(c["Semestre"] for c in classes)
    load = Counter()
    for c in classes:
        load[c["Semestre"]] += hours[c["Disciplina"]]
    preassigned = sum(1 for c in classes if c["Professor pré-atribuído"].strip())
    eligible_pairs = sum(1 for row in matrix[1:] for cell in row[1:] if cell.strip())
    used = {c["Disciplina"] for c in classes}

    category_text = ", ".join(f"{code}: {n}" for code, n in sorted(by_category.items()))
    return [
        ["Professores", f"{len(professors)} ({category_text})"],
        ["Professores fora dos objetivos (S, V, E)", str(excluded)],
        ["Ativos no semestre 1 / 2",
         f"{sum(p['Ativo semestre 1'] == '1' for p in professors)} / "
         f"{sum(p['Ativo semestre 2'] == '1' for p in professors)}"],
        ["Disciplinas cadastradas / ofertadas", f"{len(disciplines)} / {len(used)}"],
        ["Turmas (semestre 1 / 2)",
         f"{len(classes)} ({per_semester['1']} / {per_semester['2']})"],
        ["Soma da CH das turmas, semestre 1 / 2",
         f"{num(load['1'], 0)} / {num(load['2'], 0)}"],
        ["Turmas pré-atribuídas", str(preassigned)],
        ["Preferências declaradas",
         f"{len(preferences)} (de {len({p['Professor'] for p in preferences})} professores)"],
        ["Pares professor–disciplina elegíveis",
         f"{eligible_pairs} ({len(matrix) - 1} professores × {len(matrix[0]) - 1} disciplinas)"],
    ]


def describe_values(values: list[float]) -> list[str]:
    sd = statistics.stdev(values) if len(values) > 1 else 0.0
    return [num(statistics.mean(values)), num(sd), num(min(values)), num(max(values))]


def describe(runs: list[dict], k: int) -> list[str]:
    return describe_values([r[f"final{k}"] for r in runs])


def lex_better(a: dict, b: dict) -> int:
    """1 when a beats b in lexicographic order, -1 when b beats a, 0 on a tie"""
    ka, kb = lex_key(exact(a)), lex_key(exact(b))
    return (ka > kb) - (ka < kb)


def permutation_p(low: list[float], high: list[float]) -> float:
    """One-sided p that `high` has the larger mean, by random relabelling.

    Seeded, so the tables come out the same on every run.
    """
    rng = random.Random(0)
    observed = statistics.mean(high) - statistics.mean(low)
    pooled = low + high
    hits = 0
    for _ in range(PERMUTATIONS):
        rng.shuffle(pooled)
        diff = statistics.mean(pooled[len(low):]) - statistics.mean(pooled[:len(low)])
        hits += diff >= observed
    return hits / PERMUTATIONS


def main() -> None:
    runs = {r["id"]: r for r in (load_run(d) for d in sorted((ROOT / "runs").iterdir())) if r}
    fields = list(next(iter(runs.values())).keys()) if runs else []
    with open(ROOT / "runs.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(runs.values())
    out = ["# Tabelas dos experimentos (gerado por scripts/analyze.py)", ""]

    out += ["## 5.1 Instância", "", md_table(["Item", "Valor"], instance_stats()), ""]

    obj_header = ["Obj 1 (máx)", "Obj 2 (máx)", "Obj 3 (mín)", "Obj 4 (mín)"]
    out += ["## Todas as execuções (valores finais)", ""]
    rows = []
    for r in runs.values():
        rows.append([r["id"], r["budgets"], r["status"].lower()]
                    + [num(r[f"final{k}"]) for k in range(1, 5)]
                    + [num(r["gap1"]) + " %", num(r["solver_s"], 1)])
    out += [md_table(["Execução", "Orçamento [s]", "Status"] + obj_header
                     + ["Gap obj 1", "Tempo [s]"], rows), ""]

    comp_path = ROOT / "comparisons" / "5.2" / "compare.json"
    if comp_path.exists():
        body = json.loads(comp_path.read_text())["body"]
        out += ["## 5.2 DPD + manual × Atridis", ""]
        rows = [[row["Solução"]] + [num(row[f"{name} (Obj {k})"])
                                    for k, (name, _) in enumerate(OBJECTIVES, start=1)]
                for row in body["global_comparison"]]
        out += [md_table(["Solução"] + obj_header, rows), ""]

    present = [runs[i] for i in ("A1", "A2") if i in runs]
    if present:
        out += ["## 5.2 Detalhe das etapas", ""]
        rows = []
        for r in present:
            for k, (name, _) in enumerate(OBJECTIVES, start=1):
                rows.append([r["id"], name, r[f"status{k}"].lower(), num(r[f"bound{k}"]),
                             num(r[f"gap{k}"]) + " %", num(r[f"stage{k}"]),
                             num(r[f"final{k}"]), num(r[f"time{k}"], 1)])
        out += [md_table(["Execução", "Etapa", "Status", "Limite", "Gap", "Valor da etapa",
                          "Valor final", "Tempo [s]"], rows), ""]

    groups = {
        prefix: [r for i, r in runs.items() if i[0] == prefix and i[1:].isdigit()]
        for prefix, _ in DURATIONS
    }
    groups = {prefix: group for prefix, group in groups.items() if group}
    labels = dict(DURATIONS)
    if not groups:
        (ROOT / "tabelas.md").write_text("\n".join(out), encoding="utf-8")
        return

    out += ["## 5.3 Repetições por duração", ""]
    rows = []
    for prefix, group in groups.items():
        for k, (name, _) in enumerate(OBJECTIVES, start=1):
            rows.append([labels[prefix], str(len(group)), name] + describe(group, k))
        rows.append([labels[prefix], str(len(group)), "Gap obj 1 [%]"]
                    + describe_values([r["gap1"] for r in group]))
    out += [md_table(["Duração", "n", "Métrica", "Média", "Desvio padrão", "Mínimo",
                      "Máximo"], rows), ""]

    out += ["## 5.3 Melhor execução de cada duração (ordem lexicográfica)", ""]
    rows = []
    best_ids = {}
    for prefix, group in groups.items():
        best = max(group, key=lambda r: lex_key(exact(r)))
        worst = min(group, key=lambda r: lex_key(exact(r)))
        best_ids[prefix] = best["id"]
        rows.append([labels[prefix], f"melhor {best['id']}"] + [num(v) for v in finals(best)])
        rows.append([labels[prefix], f"pior {worst['id']}"] + [num(v) for v in finals(worst)])
    out += [md_table(["Duração", "Execução"] + obj_header, rows), ""]
    # Read by after-batch.sh, which compares these runs for the monografia figure.
    (ROOT / "best.json").write_text(json.dumps(best_ids, indent=2), encoding="utf-8")

    out += ["## 5.3 Médias de obj 1 entre durações (permutação, unilateral)", ""]
    rows = []
    for (pa, a), (pb, b) in combinations(groups.items(), 2):
        low, high = [r["final1"] for r in a], [r["final1"] for r in b]
        rows.append([f"{labels[pb]} > {labels[pa]}",
                     num(statistics.mean(high) - statistics.mean(low)),
                     num(permutation_p(low, high), 4)])
    out += [md_table(["Hipótese", "Diferença das médias", "p"], rows), ""]

    out += ["## 5.3 Mesmo orçamento: uma execução longa × melhor de n curtas", "",
            "Todas as combinações de n execuções curtas contra cada execução longa.", ""]
    rows = []
    for long_prefix, short_prefix, n in EQUAL_BUDGET:
        longs, shorts = groups.get(long_prefix), groups.get(short_prefix)
        if not longs or not shorts or len(shorts) < n:
            continue
        wins = losses = ties = 0
        for subset in combinations(shorts, n):
            best = max(subset, key=lambda r: lex_key(exact(r)))
            for long_run in longs:
                outcome = lex_better(long_run, best)
                wins += outcome == 1
                losses += outcome == -1
                ties += outcome == 0
        total = wins + losses + ties
        rows.append([f"1 × {labels[long_prefix]}", f"melhor de {n} × {labels[short_prefix]}",
                     num(100 * wins / total, 1) + " %", num(100 * losses / total, 1) + " %",
                     num(100 * ties / total, 1) + " %"])
    out += [md_table(["Longa", "Curtas", "Longa vence", "Curtas vencem", "Empate"], rows), ""]

    (ROOT / "tabelas.md").write_text("\n".join(out), encoding="utf-8")
    print(f"{len(runs)} runs -> tabelas.md, runs.csv")


if __name__ == "__main__":
    main()
