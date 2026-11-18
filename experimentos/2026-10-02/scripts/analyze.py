"""Monta as tabelas de resultado do experimento a partir das execuções salvas.

Lê runs/*/status.json, runs/*/meta.json e a comparação da 5.2 e escreve
tabelas.md (pt-BR, para a monografia) e runs.csv (uma linha por execução).
A distribuição de 2 minutos também usa a rodada de 2026-10-01, que rodou o
mesmo otimizador com as mesmas configurações. Só biblioteca padrão.
"""
import csv
import io
import json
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
SHORT_IDS = ["A1", "S01", "S02", "S03"]
LONG_IDS = ["A2", "L1"]
OUTLINE_SHORTS = ["S01", "S02", "S03"]
OUTLINE_LONG = "L1"
ROUND1_DIR = ROOT.parent / "2026-10-01" / "runs"
# Da rodada 1, a 50/10/50/10 sem folga: a mesma configuração de SHORT_IDS
ROUND1_SHORT_IDS = ["A1"] + [f"S{i:02d}" for i in range(1, 11)]
# Da rodada 1, a 150/30/150/30: duração que esta rodada não rodou
ROUND1_MID_IDS = ["A2", "L1", "L2", "L3"]


def metric_table(content: str) -> dict[str, str]:
    """Lê um relatório de duas colunas "Métrica,Valor" como dict."""
    return {row["Métrica"]: row["Valor"] for row in csv.DictReader(io.StringIO(content))}


def load_run(run_dir: Path) -> dict | None:
    """Lê uma execução; None se ela não terminou com COMPLETED."""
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
    return run


def lex_key(values: list[float]) -> tuple[float, ...]:
    """Monta a chave em que a melhor solução lexicográfica é a maior."""
    return tuple(v if sense == "max" else -v for v, (_, sense) in zip(values, OBJECTIVES))


def finals(run: dict) -> list[float]:
    return [run[f"final{k}"] for k in range(1, 5)]


def num(value: float, places: int = 2) -> str:
    """Formata com vírgula decimal e sem zeros à direita."""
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
    """Retorna média, desvio padrão, mínimo e máximo, já formatados."""
    sd = statistics.stdev(values) if len(values) > 1 else 0.0
    return [num(statistics.mean(values)), num(sd), num(min(values)), num(max(values))]


def describe(runs: list[dict], k: int) -> list[str]:
    return describe_values([r[f"final{k}"] for r in runs])


def mann_whitney_exact(low: list[float], high: list[float]) -> tuple[int, float]:
    """Testa por Mann–Whitney exato, unilateral, se `high` fica acima de `low`.

    Returns:
        U (pares em que o valor de `high` vence, empate vale meio) e p
    """
    def u_stat(a: list[float], b: list[float]) -> float:
        return sum(1.0 if y > x else 0.5 if y == x else 0.0 for x in a for y in b)

    observed = u_stat(low, high)
    pooled = low + high
    splits = list(combinations(range(len(pooled)), len(high)))
    hits = 0
    for chosen in splits:
        b = [pooled[i] for i in chosen]
        a = [pooled[i] for i in range(len(pooled)) if i not in chosen]
        hits += u_stat(a, b) >= observed
    return int(observed), hits / len(splits)


def main() -> None:
    runs = {r["id"]: r for r in (load_run(d) for d in sorted((ROOT / "runs").iterdir())) if r}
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

    for ids, title in ((["A1", "A2"], "5.2 Detalhe das etapas"),
                       (["S01", "S02", "S03", "L1"], "5.3 Detalhe das etapas")):
        present = [runs[i] for i in ids if i in runs]
        if not present:
            continue
        out += [f"## {title}", ""]
        rows = []
        for r in present:
            for k, (name, _) in enumerate(OBJECTIVES, start=1):
                rows.append([r["id"], name, r[f"status{k}"].lower(), num(r[f"bound{k}"]),
                             num(r[f"gap{k}"]) + " %", num(r[f"stage{k}"]),
                             num(r[f"final{k}"]), num(r[f"time{k}"], 1)])
        out += [md_table(["Execução", "Etapa", "Status", "Limite", "Gap", "Valor da etapa",
                          "Valor final", "Tempo [s]"], rows), ""]

    outline = [runs[i] for i in OUTLINE_SHORTS if i in runs]
    if len(outline) == len(OUTLINE_SHORTS) and OUTLINE_LONG in runs:
        best = max(outline, key=lambda r: lex_key(finals(r)))
        long_run = runs[OUTLINE_LONG]
        short_total = sum(r["budget"] for r in outline)
        diff = (lex_key(finals(best)) > lex_key(finals(long_run))) - (
            lex_key(finals(best)) < lex_key(finals(long_run)))
        winner = {1: "melhor das curtas", -1: "longa", 0: "empate"}[diff]
        out += [f"## 5.3 Melhor de {len(outline)} curtas ({short_total} s no total) × "
                f"1 longa ({long_run['budget']} s)", ""]
        rows = [[f"Melhor de {'+'.join(OUTLINE_SHORTS)} ({best['id']})"]
                + [num(v) for v in finals(best)],
                [OUTLINE_LONG] + [num(v) for v in finals(long_run)]]
        out += [md_table(["Solução"] + obj_header, rows), "",
                f"Vence pela ordem lexicográfica: {winner}.", ""]

    round1 = [r for r in (load_run(ROUND1_DIR / i) for i in ROUND1_SHORT_IDS) if r]
    for r in round1:
        r["id"] = f"2026-10-01/{r['id']}"
    shorts = [runs[i] for i in SHORT_IDS if i in runs] + round1
    longs = [runs[i] for i in LONG_IDS if i in runs]
    if shorts and longs:
        short_s, long_s = shorts[0]["budget"], longs[0]["budget"]
        out += [f"## 5.3 Todas as execuções de {short_s} s (n = {len(shorts)}) × "
                f"{long_s} s (n = {len(longs)})", "",
                f"As de {short_s} s incluem {len(round1)} da rodada de 2026-10-01, com o "
                "mesmo otimizador e a mesma configuração (50/10/50/10, sem folga).", ""]
        rows = []
        for k, (name, _) in enumerate(OBJECTIVES, start=1):
            rows.append([name, f"{short_s} s"] + describe(shorts, k))
            rows.append([name, f"{long_s} s"] + describe(longs, k))
        rows.append(["Gap obj 1 [%]", f"{short_s} s"]
                    + describe_values([r["gap1"] for r in shorts]))
        rows.append(["Gap obj 1 [%]", f"{long_s} s"]
                    + describe_values([r["gap1"] for r in longs]))
        out += [md_table(["Métrica", "Execução", "Média", "Desvio padrão", "Mínimo", "Máximo"],
                         rows), ""]
        u, p = mann_whitney_exact([r["final1"] for r in shorts], [r["final1"] for r in longs])
        out += [f"Mann–Whitney exato, obj 1, {long_s} s > {short_s} s: U = {u} de "
                f"{len(shorts) * len(longs)}, p unilateral = {num(p, 4)}.", ""]

    mids = [r for r in (load_run(ROUND1_DIR / i) for i in ROUND1_MID_IDS) if r]
    by_duration = [group for group in (shorts, mids, longs) if group]
    if len(by_duration) > 1:
        rows = []
        for group in by_duration:
            values = [r["final1"] for r in group]
            over_470 = sum(v >= 470 for v in values)
            rows.append([f"{group[0]['budget']} s", str(len(group))]
                        + describe_values(values) + [str(over_470)])
        out += ["## 5.3 Satisfação global por duração, as duas rodadas", "",
                md_table(["Duração", "n", "Média", "Desvio padrão", "Mínimo", "Máximo",
                          "≥ 470"], rows), ""]

    (ROOT / "tabelas.md").write_text("\n".join(out), encoding="utf-8")

    fields = list(next(iter(runs.values())).keys()) if runs else []
    with open(ROOT / "runs.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(runs.values())
    print(f"{len(runs)} runs -> tabelas.md, runs.csv")


if __name__ == "__main__":
    main()
