# Experiments for chapter 5 (Resultados), run 2026-10-08

This round replaces `../2026-10-02/` and is the one the monografia uses. The
orientor changed objectives 1 and 3 into means over `P^otm` (commit `2c7c8c3`),
so every number in chapter 5 had to be measured again. The runs also give 5.3
fifteen repetitions per duration instead of three.

Every run used the "no slack" setting: relaxation factors 1 / 1 / 0, where the
objective-3 slack counts total disciplines over `P^otm`. Budgets keep the 5:1:5:1
split of the system default:

| Duration | Budgets [s] | Runs |
|---|---|---|
| 2 min | 50/10/50/10 | A1, S01–S15 |
| 6 min | 150/30/150/30 | M01–M15 |
| 15 min | 375/75/375/75 | A2, L01–L15 |

Constraint limits stayed at their defaults (TO 4, Δ 4, DR 2, PDS 2), with S, V
and E excluded. Every run went through the real UI, with headless Chromium
driving the production stack. Paste-ready pt-BR tables are in `tabelas.md` and
one row per run is in `runs.csv`, both written by `scripts/analyze.py`.

A1 and A2 ran on the evening of 2026-10-08. The 45 runs for 5.3 ran overnight
from 23:00 to 05:05, interleaved S, M, L so that any drift in the machine hits
all three durations alike. The `atridis-night` systemd user timer started
`scripts/night.sh`, which held a sleep inhibitor for the whole batch. Then
`scripts/after-batch.sh` ran the analysis and took the Fig. 14 screenshots.
All 47 runs completed on the first attempt. Commits after `2c7c8c3` touch only
`ComparisonPage.tsx`, so every run used the same model code.

## Which run is which

| Run id | Monografia name |
|---|---|
| A1 | 5.2 Execução 1 (2 min) |
| A2 | 5.2 Execução 2 (15 min) |
| S01–S15, M01–M15, L01–L15 | 5.3, the 15 repetitions per duration, summarized in a table |
| S11, M15, L04 | 5.3, the best run of each duration (Fig. 14) |

"Best" is lexicographic on the four objectives, ranked on the reported
2-decimal means, as the UI and the monografia show them. Runs that round alike
tie, like M15 and L04 at 8.98. `analyze.py` recomputes the means from each
run's per-professor rows only to cross-check the report.

## Figure map

| Monografia | File | Copied to `monografia/images/` as |
|---|---|---|
| Ch. 4 figures that show objective values | `cap4/{run_progress,global_comparison,objective_ladder,histograms,histograms_excluded}.png` | same names |
| 5.2 Execução 1 (setup and stages) | `runs/A1/figura-execucao.png` | `results/run_short.png` |
| 5.2 Execução 2 (setup and stages) | `runs/A2/figura-execucao.png` | `results/run_long.png` |
| 5.2 DPD + manual × Execuções 1 and 2, table | `comparisons/5.2/tabela.png` | `results/manual_table.png` |
| 5.2 the same, histograms | `comparisons/5.2/histogramas.png` | `results/manual_histograms.png` |
| 5.3 best run of each duration | `comparisons/5.3-melhores/tabela.png` | `results/repeated_vs_long_table.png` |

On 2026-10-09 the UI stopped ticking a row where every solution ties, so
`comparisons/5.2`, `comparisons/5.3-melhores` and `cap4/global_comparison.png`
were retaken from the same inputs. The values did not change, only the ticks.
`cap4/global_comparison.png` was compared against the same
`solution_FEASIBLE_2026_10_08_18_28_28.csv`, so it still matches the other
chapter 4 figures.

`cap4/category_settings.png` and `cap4/solver_setup.png` show no objective
values, so the monografia keeps its earlier versions. The old Fig. 13
(`repeated_table.png`) is gone. 5.3 now shows a LaTeX table
of means per duration instead.

Each run folder holds `setup-full.png`, `result-full.png`, `ladder.png`,
`figura-execucao.png`, `solution.csv` (the CSV the UI exports), `status.json`
(the raw API answer with bounds, gaps and the log) and `meta.json` (budgets,
relaxation, wall time, start time). Each comparison folder holds the uploaded
`inputs/`, `tabela.png`, `histogramas.png`, `figura-comparacao.png`, `full.png`
and `compare.json`.

## 5.1 Platform

The machine and stack are the same as in `../2026-10-02/`: AMD Ryzen 5 5600X
(6 cores / 12 threads), 24 GB RAM, Fedora Linux 44 (kernel 7.2.8), Podman 5.8.7,
Python 3.13.16 and OR-Tools 9.15.6755 in the API container, and CP-SAT with 12
workers. Runs were sequential. Each one waited until the CPU was under 10 % busy
before it started, and `runs.log` records 0 % at every start.

## What came out

**5.2.** Both runs beat DPD + manual on objectives 1 and 2. A1 proved
objective 2 optimal.

| | Obj 1 (max) | Obj 2 (max) | Obj 3 (min) | Obj 4 (min) |
|---|---|---|---|---|
| DPD + manual | 8.10 | 1.2 | 2.62 | 5 |
| Execução 1 (A1, 2 min) | 8.78 | 5.5 | 2.66 | 5 |
| Execução 2 (A2, 15 min) | 8.95 | 5.4 | 2.74 | 5 |

**5.3.** Objective 1 by duration, 15 runs each:

| Duration | Mean | SD | Min | Max | Mean gap obj 1 |
|---|---|---|---|---|---|
| 2 min | 8.72 | 0.10 | 8.50 | 8.85 | 8.68 % |
| 6 min | 8.86 | 0.06 | 8.76 | 8.98 | 5.89 % |
| 15 min | 8.89 | 0.07 | 8.77 | 8.98 | 5.20 % |

- Most of the gain comes between 2 and 6 minutes. A one-sided permutation test
  gives p = 0.0001 for 6 > 2 min and p = 0.17 for 15 > 6 min.
- No 2-minute run reached 8.90. Five 6-minute runs and eight 15-minute runs did.
- With similar machine time, one 6-minute run beats the best of three 2-minute
  runs in 71.6 % of the 6,825 pairings (every 3-run group against every 6-minute
  run). One 15-minute run beats the best of seven 2-minute runs in 67.4 % of
  96,525. The best of two 6-minute runs beats one 15-minute run in 54.9 % of
  1,575, with 0.8 % ties.
- Objectives 2–4 do not follow the trend. S07 and S08 are the only runs with
  objective 4 = 4, and they did so at a lower objective 1.
- All 47 runs beat DPD + manual on objectives 1 and 2. Only 9 beat it on
  objective 3 (2.62). No run proved objective 1 or 3 optimal. The objective-1
  gap ranges from 3.76 % to 10.82 %.

The permutation test is not in the monografia text. It is here only to back
the claim that 6 and 15 minutes differ little.

## Reproducing

```bash
./run.sh up -d
export NODE_PATH=~/.local/share/playwright-driver/node_modules
bash experimentos/2026-10-08/scripts/run-all.sh            # all 47, skips completed runs
bash experimentos/2026-10-08/scripts/run-all.sh S03 L07    # selected runs
bash experimentos/2026-10-08/scripts/after-batch.sh        # analysis and Fig. 14
```

`solve.cjs <id> t1 t2 t3 t4 [r1 r2 r3]` runs a single solve, and `compare.cjs
<id> "<label>=<solution.csv>" ...` runs a single comparison.
