"""Monta as tabelas de resultado do experimento a partir das execuções salvas.

Lê runs/*/status.json, runs/*/meta.json e a comparação da 5.2 e escreve
tabelas.md (pt-BR, para a monografia) e runs.csv (uma linha por execução).
Só biblioteca padrão.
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
SHORT_IDS = [f"S{i:02d}" for i in range(1, 11)]
LONG_IDS = ["L1", "L2", "L3"]
# Cada longa contra as três curtas que rodaram logo antes, para todo par gastar
# os mesmos 360 s.
PAIRS = [(["S01", "S02", "S03"], "L1"), (["S04", "S05", "S06"], "L2"),
         (["S07", "S08", "S09"], "L3")]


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


def describe(runs: list[dict], k: int) -> list[str]:
    """Retorna média, desvio padrão, mínimo e máximo do objetivo k."""
    values = [r[f"final{k}"] for r in runs]
    sd = statistics.stdev(values) if len(values) > 1 else 0.0
    return [num(statistics.mean(values)), num(sd), num(min(values)), num(max(values))]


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

    shorts = [runs[i] for i in SHORT_IDS if i in runs]
    longs = [runs[i] for i in LONG_IDS if i in runs]
    if shorts and longs:
        out += [f"## 5.3 Curtas (n = {len(shorts)}, 120 s) × longas (n = {len(longs)}, 360 s)",
                ""]
        rows = []
        for k, (name, _) in enumerate(OBJECTIVES, start=1):
            rows.append([name, "120 s"] + describe(shorts, k))
            rows.append([name, "360 s"] + describe(longs, k))
        out += [md_table(["Objetivo", "Execução", "Média", "Desvio padrão", "Mínimo", "Máximo"],
                         rows), ""]
        u, p = mann_whitney_exact([r["final1"] for r in shorts], [r["final1"] for r in longs])
        out += [f"Mann–Whitney exato, obj 1, longas > curtas: U = {u} de "
                f"{len(shorts) * len(longs)}, p unilateral = {num(p, 4)}.", ""]

        out += ["## 5.3 Mesmo orçamento: melhor de 3 × 120 s contra 1 × 360 s", ""]
        rows = []
        for short_ids, long_id in PAIRS:
            group = [runs[i] for i in short_ids if i in runs]
            if len(group) < 3 or long_id not in runs:
                continue
            best = max(group, key=lambda r: lex_key(finals(r)))
            long_run = runs[long_id]
            winner = ("3 × 120 s" if lex_key(finals(best)) > lex_key(finals(long_run))
                      else "1 × 360 s" if lex_key(finals(best)) < lex_key(finals(long_run))
                      else "empate")
            rows.append([f"{'+'.join(short_ids)} → {best['id']}"]
                        + [num(v) for v in finals(best)]
                        + [long_id] + [num(v) for v in finals(long_run)] + [winner])
        out += [md_table(["Melhor das curtas", "Obj 1", "Obj 2", "Obj 3", "Obj 4",
                          "Longa", "Obj 1", "Obj 2", "Obj 3", "Obj 4", "Vence (lexicográfico)"],
                         rows), ""]

    (ROOT / "tabelas.md").write_text("\n".join(out), encoding="utf-8")

    fields = list(next(iter(runs.values())).keys()) if runs else []
    with open(ROOT / "runs.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(runs.values())
    print(f"{len(runs)} runs -> tabelas.md, runs.csv")


if __name__ == "__main__":
    main()
