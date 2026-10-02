# Experiments for chapter 5 (Resultados), run 2026-10-01

Superseded by `../2026-10-02/`, which uses a 15-minute long run and the UI
with decimal commas. Kept as the record of the 120 s / 360 s design.

All runs used the outline's "no slack" setting (relaxation 1.0 / 1.0 / 0). Short
runs got 50/10/50/10 s (120 s in total) and long runs got 150/30/150/30 s
(360 s in total). Every run went through the real UI, with headless Chromium
driving the production stack. The figures are therefore exactly what a user
sees. Paste-ready tables in pt-BR are in `tabelas.md`, and one row per run is
in `runs.csv`.

## Figure map

| Monografia | File |
|---|---|
| 5.2 Execução 1 (screen) | `runs/A1/figura-execucao.png` |
| 5.2 Execução 2 (screen) | `runs/A2/figura-execucao.png` |
| 5.2 DPD+manual × Execuções 1 e 2 | `comparisons/5.2/figura-comparacao.png` (also `tabela.png` and `histogramas.png` on their own) |
| 5.3 Execuções 1–3 (screens, if wanted) | `runs/S01`, `runs/S02`, `runs/S03` → `figura-execucao.png` |
| 5.3 Execução 4 (screen, if wanted) | `runs/L1/figura-execucao.png` |
| 5.3 the three repetitions side by side | `comparisons/5.3a-repeticoes/` |
| 5.3 best of 3 × 120 s against 1 × 360 s | `comparisons/5.3b-mesmo-orcamento/` |
| 5.3 extra: the three long runs | `comparisons/5.3c-longas/` |

Each run folder also has the following:

- `setup-full.png` and `result-full.png`: the whole page.
- `ladder.png`: the stage table alone.
- `solution.csv`: the CSV the UI exports.
- `status.json`: the raw API answer, with bounds, gaps and the log.
- `meta.json`: the budgets, the wall time and the start time.

Each comparison folder also keeps its `compare.json`. The comparison values
match the solver's own final values for every run, which I checked.

## 5.1 Platform

- **CPU:** AMD Ryzen 5 5600X, 6 cores / 12 threads, up to 4.65 GHz.
- **Memory and OS:** 23 GiB RAM, Fedora Linux 44 (kernel 7.2.6).
- **Containers:** Podman 5.8.7 with podman-compose 1.6.0, running the
  production compose file (`docker-compose.yaml`).
- **API container:** `python:3.13-slim` with Python 3.13.16 and OR-Tools
  9.15.6755 (CP-SAT).
- **Solver threads:** CP-SAT used 12 workers. The code never sets
  `num_workers`, and the solver log inside the container reports "Starting
  search at 0.00s with 12 workers".
- **Browser:** headless Chromium driven by Playwright 1.61.1.
- **Scheduling:** runs were sequential. Before each start the script paused
  20 s and waited for the 1-minute load average to drop below 2.0. The load at
  each start, between 1.6 and 1.96, is logged in `runs.log`.

The instance statistics are the first table in `tabelas.md`. In short:
71 professors, 10 of them (S/V/E) left out of the objectives, 239 classes, 106
of them preassigned, 994 preferences and 413 eligible professor–discipline
pairs.

## What came out

**5.2 holds.** Execução 1 (A1, 120 s) beats DPD+manual on objectives 1–3 and
ties on objective 4. Execução 2 (A2, 360 s) beats A1 lexicographically.

| | Obj 1 (max) | Obj 2 (max) | Obj 3 (min) | Obj 4 (min) |
|---|---|---|---|---|
| DPD + manual | 429.52 | 1.2 | 139 | 5 |
| Execução 1 (120 s) | 457.36 | 5.33 | 134 | 5 |
| Execução 2 (360 s) | 464.19 | 3.6 | 133 | 5 |

A2's objective 2 is lower than A1's, which is expected. With no slack, a
higher objective 1 leaves less room for balance, and objective 1 decides the
order.

**5.3: the outline's single pair is a coin flip, and the full data favours
long runs.**

- **The outline's pair (runs 1–4).** The best of S01–S03 (S03, 464.92)
  edges L1 (464.53) on objective 1 by 0.39. L1 is better on objectives 2 and
  3. A margin this small is noise.
- **All three equal-budget pairs.** The long run wins 2 of 3: L2 beats the
  best of S04–S06 by 6.82 and L3 beats the best of S07–S09 by 11.30.
- **Distribution of objective 1.** Short runs: 460.05 ± 4.01 (n = 10, range
  453.94–464.92). Long runs: 469.72 ± 4.69 (n = 3, range 464.53–473.66). An
  exact one-sided Mann–Whitney test gives U = 29 of 30, p = 0.007. A1 and A2
  are also no-slack runs of 120 s and 360 s. Adding them gives 459.81 ± 3.89
  (n = 11) against 468.34 ± 4.72 (n = 4), with U = 42 of 44 and p = 0.003.
- **Gap on objective 1.** It is 6.7–12.0 % for short runs and 5.3–7.3 % for
  long runs. No run proved optimality on objective 1 or 3.

## Things to know before writing

- **`resumo-otimalidade.txt` §4 is out of date.** It concludes that repeating
  beats running longer. That was measured on an older model, where objective
  1 sat around 440. On the current model, tripling the time gains about 9.7
  points on average, more than twice the spread between identical runs. Write
  5.3 from these numbers, not from the note.
- **Your old screenshots used a different scale.** They show DPD+manual at
  469.52 and a run at 495.3; today the same DPD+manual file scores 429.52. The
  model changed, so none of the old figures can be mixed with these.
- **The balance stages do not always finish in under a second.** Objective 2
  used its whole budget in 13 of 15 runs. Objective 4 proved optimality only in
  S01 and S03, which is why those two runs ended about 10 s early (110 s). The
  comment in `api/src/config.py` claiming that the balance objectives prove in
  under a second does not hold for this data with no slack.
- **The UI shows dot decimals.** Text like "0.0% de folga" and values like
  "457.36" appear in every figure. In pt-BR the separator is a comma. If you
  fix this, re-run the scripts below to retake every figure; the solutions do
  not need re-solving for the comparisons.
- **Some English strings still reach users**, against the pt-BR rule. I left
  them alone:
  - The toast `Could not import ${file.name}` in
    `ui/src/components/ImportBar.tsx`.
  - "Raw Framework Standard Output Stream" in
    `ui/src/components/results/ResultPanel.tsx`.
  - "Found … issue(s) in uploaded files" in `ui/src/pages/ComparisonPage.tsx`.
  - The API's failed-job message "Stage 1 failed: Solver timed out after
    3.00s.", which the setup page displays.

## Reproducing

```bash
podman compose -f docker-compose.yaml up -d --build   # or ./run.sh up -d
export NODE_PATH=~/.local/share/playwright-driver/node_modules
bash experimentos/2026-10-01/scripts/run-all.sh   # skips runs already completed
node experimentos/2026-10-01/scripts/compare.cjs <id> "<label>=<solution.csv>" ...
python3 experimentos/2026-10-01/scripts/analyze.py
```

`solve.cjs <id> t1 t2 t3 t4 [r1 r2 r3]` runs a single solve. To redo the
whole batch, move `runs/` aside first.
