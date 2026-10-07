# Experiments for chapter 5 (Resultados), run 2026-10-02

This is the round the monografia uses. It replaces `../2026-10-01/`, which ran
long runs of 360 s and showed dot decimals in the UI.

Every run used the outline's "no slack" setting: relaxation factors 1 / 1 / 0.
Short runs got 50/10/50/10 s (2 min) and long runs got 375/75/375/75 s
(15 min), both keeping the 5:1:5:1 split of the system default. Constraint
limits stayed at their defaults (TO 4, Δ 4, DR 2, PDS 2), with S, V and E
excluded. Every run went through the real UI, with headless Chromium driving
the production stack, so the figures are exactly what a user sees. Paste-ready
tables in pt-BR are in `tabelas.md`, and one row per run is in `runs.csv`.

## Which run is which

The text numbers its executions across the whole chapter (Execuções 1–2 in 5.2, 3–6 in 5.3), so the run ids here differ
from the names in the text.

| Run id | Budget | Monografia name |
|---|---|---|
| A1 | 2 min | 5.2 Execução 1 |
| A2 | 15 min | 5.2 Execução 2 |
| S01, S02, S03 | 2 min | 5.3 Execuções 3, 4 and 5 |
| L1 | 15 min | 5.3 Execução 6 |

## Figure map

| Monografia | File | Copied to `monografia/images/results/` as |
|---|---|---|
| 5.2 Execução 1 (setup and stages) | `runs/A1/figura-execucao.png` | `run_short.png` |
| 5.2 Execução 2 (setup and stages) | `runs/A2/figura-execucao.png` | `run_long.png` |
| 5.2 DPD + manual × Execuções 1 and 2, table | `comparisons/5.2/tabela.png` | `manual_table.png` |
| 5.2 the same, histograms | `comparisons/5.2/histogramas.png` | `manual_histograms.png` |
| 5.3 Execuções 3–5 side by side | `comparisons/5.3a-repeticoes-v2/tabela.png` | `repeated_table.png` |
| 5.3 best of Execuções 3–5 × Execução 6 | `comparisons/5.3b-repeticoes-x-longa-v2/tabela.png` | `repeated_vs_long_table.png` |

Comparison labels carry no duration ("Execução 2", not "Execução 2 (15 min)"):
the histogram legend cuts names over 18 characters in the middle, which made
"Execução …(15 min)". The captions give the durations.

Each run folder also has the following:

- `setup-full.png` and `result-full.png`: the whole page.
- `ladder.png`: the stage table alone.
- `solution.csv`: the CSV the UI exports.
- `status.json`: the raw API answer, with bounds, gaps and the log.
- `meta.json`: the budgets, the wall time and the start time.

Each comparison folder also keeps `figura-comparacao.png` (table above
histograms), `full.png` and `compare.json`. The evaluator's values match the
solver's own final values for every run, which I checked.

## 5.1 Platform

- **CPU:** AMD Ryzen 5 5600X, 6 cores / 12 threads, up to 4.65 GHz.
- **Memory and OS:** 24 GB RAM, Fedora Linux 44 (kernel 7.2.6).
- **Containers:** Podman 5.8.7 with podman-compose 1.6.0, running the
  production compose file (`docker-compose.yaml`).
- **API container:** `python:3.13-slim` with Python 3.13.16 and OR-Tools
  9.15.6755 (CP-SAT).
- **Solver threads:** CP-SAT used 12 workers. The code never sets
  `num_workers`, and the solver log reports "Starting search at 0.00s with 12
  workers".
- **Browser:** headless Chromium driven by Playwright 1.61.1.
- **Scheduling:** runs were sequential. Before each start the script paused
  10 s and waited until the CPU was under 10 % busy over a 3 s sample. The
  value at each start, always 0 %, is in `runs.log`.

Instance, from `tabelas.md`: 71 professors, 10 of them (S/V/E) left out of
the objectives, 53 in `P^otm`, 239 classes (120 / 119), 913 weekly class-hours
(450 / 463), 106 preassigned classes, 994 preferences from 52 professors and
413 eligible professor–discipline pairs.

## What came out

**5.2 holds.** Execução 1 (2 min) beats DPD + manual on objectives 1–3 and
ties on objective 4. Execução 2 (15 min) beats Execução 1 lexicographically.

| | Obj 1 (max) | Obj 2 (max) | Obj 3 (min) | Obj 4 (min) |
|---|---|---|---|---|
| DPD + manual | 429.52 | 1.2 | 139 | 5 |
| Execução 1 (2 min) | 454.05 | 3.6 | 137 | 5 |
| Execução 2 (15 min) | 474.60 | 5.5 | 144 | 5 |

Execução 2 is worse than both on objective 3. With no slack, objective 3 can
only search among solutions that keep objective 1 at 474.60, and satisfaction
and fragmentation pull against each other. Execução 2 also proved objective 2
optimal in 0.1 s, the only stage of any run here to prove optimality.

**5.3: neither strategy wins, and the outline's own pair favours
repetition.**

- **The outline's four runs.** The best of Execuções 1–3 (S03, 467.39) beats
  Execução 4 (L1, 464.14) on objective 1, using 6 minutes of solver time
  against 15. L1 is better on objectives 2 and 3, but objective 1 decides.
- **The other 15-minute run disagrees.** A2, the 5.2 Execução 2, reached
  474.60, the highest of all 21 no-slack runs across both rounds.
- **All 21 runs, same model and same no-slack setting.** Objective 1 by
  duration, counting round 1 (also the last table in `tabelas.md`):

  | Duration | n | Mean | Min | Max |
  |---|---|---|---|---|
  | 2 min | 15 | 460.11 | 453.94 | 467.39 |
  | 6 min (round 1) | 4 | 468.33 | 464.19 | 473.66 |
  | 15 min | 2 | 469.37 | 464.14 | 474.60 |

  The mean rises with time, but runs of the same length spread over about 10
  points, as much as the gain. No 2-minute run reached 470; three of the six
  longer runs did, and the other three landed inside the 2-minute range.
- **Equal-budget pairs.** Best of three 2-minute runs against one longer run:
  round 1 had three pairs against 6-minute runs (long won 2), and this round
  has one against a 15-minute run (repetition won). Two each.
- **Gap on objective 1.** 6.7–12.0 % for 2-minute runs, 4.1 % and 6.6 % for
  the 15-minute runs. No run proved optimality on objective 1 or 3.

So the honest 5.3 is: a longer run raises the average, but CP-SAT's parallel
search is not deterministic, and one run of any length can land low. A single
long run is no guarantee against three short ones, and with n = 2 at 15
minutes the data cannot rank the two strategies. Section 4.3 of the
monografia already explains the non-determinism (`krupke:searchcore`).

## Things to know before writing

- **This changed after L1.** Before L1 finished, the only 15-minute run was
  A2, and the conclusion read "long runs win". L1 landed at 464.14, below the
  best 2-minute run of the same outline set.
- **"DPD" is never expanded** anywhere in the repo or the monografia. The
  proposal marks it `% PENDENTE`.
- **Two more 15-minute runs** would move the 15-minute row from n = 2 to
  n = 4 for 30 minutes of machine time: `bash scripts/run-all.sh L2 L3`.
  `run-all.sh` still lists S04–S21 as well, which nothing uses.

## Reproducing

```bash
podman compose -f docker-compose.yaml up -d --build   # or ./run.sh up -d
export NODE_PATH=~/.local/share/playwright-driver/node_modules
bash experimentos/2026-10-02/scripts/run-all.sh A1 A2 S01 S02 S03 L1
node experimentos/2026-10-02/scripts/compare.cjs <id> "<label>=<solution.csv>" ...
python3 experimentos/2026-10-02/scripts/analyze.py
```

`run-all.sh` skips runs that already completed. `solve.cjs <id> t1 t2 t3 t4
[r1 r2 r3]` runs a single solve.
