# Atridis

Optimization system for classes assignment using the CP-SAT solver from Google OR-Tools.

```bash
./run.sh              # start everything, then open http://localhost:8000
./run.sh dev up       # same with hot reload, on http://localhost:8080
./run.sh help         # every command
```

No prerequisites: the script installs Docker or Podman if neither is there.

**New here?** The interface is in Portuguese and the code is in English — see
[Language](#language). Read [Project Structure](#project-structure) for where things live and
[Pipeline](#pipeline) for how a solve flows; the rest of this file is reference you can come
back to.

## Problem Description

The problem consists of assigning classes to professors while respecting institutional constraints, workload limits, and faculty preferences. The objective is to produce a fair and balanced distribution of teaching assignments while maximizing overall satisfaction.

### Rules

| Rule | Meaning |
| ---- | ------- |
| R1 | Every class is assigned to exactly one professor |
| R2 | A class only goes to a professor with `W_cp > 0` — eligible, preferring, or preassigned |
| R3 | Each professor meets their own minimum annual teaching load |
| R4 | Overload above that minimum stays within the professor's cap |
| R5 | Imbalance between the two semesters stays within the professor's cap, for a professor active in both |
| R6 | Cap on PDS1/PDS2 classes per professor per semester |
| R7 | Cap on repeated classes of the same discipline per professor per year — PDS disciplines exempt, R6 already caps them |

R1–R7 are hard bounds fixed by the input. `W_min` and `N_max`, the extremes stages 2 and 4
move, are variable definitions rather than rules: `add_min_equality` and `add_max_equality`
pin them in every stage, including the three that do not optimize them.

`y_pd` — "professor `p` teaches at least one class of discipline `d` that was not
preassigned", which feeds fragmentation — is a variable definition, not a rule. It is
declared and constrained together in `_build_variables`. Preassigned classes are left out
because they are fixed: counting them would let one professor's floor set `N_max`. `N_p`
sums `y_pd` over the disciplines other than PDS1/PDS2, as the formulation defines it; R6
caps those instead.

## Requirements

None. The runner script auto-detects Docker/Podman. If only one is installed it's used automatically; if both are installed, or neither is, you're prompted to pick which one to use/install.

* **Linux** (apt, dnf, yum, zypper, pacman, or apk) and **macOS** (Homebrew): use `./run.sh`

## Project Structure

```text
.
├── api/                      FastAPI + OR-Tools (Python 3.13)
│   ├── src/
│   │   ├── data/             loading, validation, derived parameters
│   │   ├── model/            CP-SAT model, checker, evaluator, reporter
│   │   ├── utils/            exceptions, logging, problems, export
│   │   ├── api_deps.py       uploads to a validated Data, shared by the endpoints
│   │   ├── config.py         data defaults, and the per-stage SolveSettings
│   │   └── solve_progress.py Redis side of a running solve
│   ├── scripts/              Drive export into data/default; test dataset generator
│   ├── data/tests/           input datasets used as test fixtures
│   ├── tests/                pytest suite
│   ├── app.py                HTTP layer
│   ├── main.py               CLI solve
│   └── README.md             backend layout and commands
├── ui/                       React 19 + TypeScript + Chakra UI (Vite), see ui/README.md
├── experimentos/             chapter 5 runs: scripts, results, figures, one dir per round
├── docker-compose.yaml       redis + api + ui, ui published on :8000
├── docker-compose.dev.yaml   same, with hot reload, ui published on :8080
├── run.sh                    Linux/macOS runner
└── README.md
```

Three services: `redis` (job queue backing the async `/solve` endpoint), `api`, and `ui`.
Only `ui` publishes a host port; it serves the built frontend and reverse-proxies `/api/` to
the API container.

### Pipeline

```text
DataLoader ──▶ Data ──▶ PDTFModel ──┬──▶ Reporter    output tables
 CSV in        derived   CP-SAT      │
 validated     params    4 stages    ├──▶ Checker     validates an external solution
 sheets        V1–V5                 └──▶ Evaluator   scores an external solution
```

`PDTFModel` solves in four lexicographic stages: satisfaction, satisfaction balance,
fragmentation, fragmentation balance. Each stage optimizes its objective, then fixes that
optimum as a bound on every stage after it, relaxed by that stage's **relaxation factor** —
a strict lock usually leaves the lower-priority objectives no room to move at all. A
lower-priority objective can therefore never undo a higher-priority one by more than its
relaxation allows.

Objectives 1 and 3 are means over the professors the objectives range over (`P_otm`). The
model optimizes the sums, which share the optimum since `P_otm` is fixed, and divides only
when reporting. The objective-3 relaxation is posted on that sum, so it counts disciplines
over all of `P_otm`, not per professor.

Each stage also carries its own time budget and hands whatever it does not spend to the
stages after it, so a run is bounded by the sum of the four rather than by each one.

A budget and a relaxation factor per stage are what `solve()` takes, as one `SolveSettings`
(`api/src/config.py`). The CLI flags and the `/solve` query parameters are flat and numbered
— `max_time_obj1`, `relax_obj1`, and so on — and `build_solve_settings` is the one place they
become that object, so nothing downstream carries eight loose numbers.

## Language

Everything a user reads is pt-BR. Everything a developer reads is English.

pt-BR: screen text, buttons, table headers, chart labels, validation and solver messages,
report column names, and the headers of every exported CSV or JSON.

English: identifiers, comments, docstrings, log lines, CLI `--help`, API payload keys and
query parameters, and every enum *value* the code routes on — `Code` (`S1`-`S9`, `V1`-`V5`,
`R1`-`R7`, `A1`-`A3`, `PRE`, `FIX`, `GEN`), `Sheet` (its values are UI tab ids), `ErrorTarget`
fields, and the CP-SAT statuses `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN`,
`MODEL_INVALID`.

There is no i18n library and no language switcher: one audience, one language. New strings
are written in Portuguese directly, in the file where they are used.

**Report column names are payload keys, not labels.** `SolutionReporter` emits them
(`api/src/model/reporter.py`), the UI indexes the exact strings
(`ui/src/components/results/columnLayouts.ts`, `utils/histograms.ts`,
`pages/ComparisonPage.tsx`), and they become the exported file's headers. `resolveColumns`
falls back to a flat, ungrouped table when one key does not match — silently, with no error.
Rename one and you rename all of them, in the same commit. The same holds for the metric
names in the global-results table, which `ObjectiveLadder.tsx` rebuilds by template
(`Limite obj 1 (Satisfação global)`), and for the per-solution comparison prefixes
(`Peso [nome]`), which `histograms.ts` splits on.

### Glossary

One concept, one term, everywhere. The terms come from the monografia, which is the
authority; a term missing here is looked up there before a new one is invented.

| Concept | pt-BR | Note |
|---|---|---|
| teaching load, per semester | carga horária atribuída por semestre | report shows `(STL_p1)`, `(STL_p2)` |
| minimum teaching load | carga horária mínima | group heading shows `(STL_min)` |
| annual average load | carga horária atribuída — média | annual figure divided by 2 |
| teaching overload | carga horária excedente | report shows `(TO_p)`, bound `(TO_max)` |
| imbalance | desbalanceamento | report shows `(Δ_p)`, bound `(Δ_max)`; `Δ` is U+0394 |
| distinct disciplines | disciplinas diferentes | report shows `(N_p)`; preassigned classes and PDS left out |
| preassigned disciplines | disciplinas pré-atribuídas | report shows `(pre_p)`: non-PDS ones reached only through a preassignment |
| teaches PDS | leciona PDS | report shows `(PDS_p)`, 1 or 0; `N + PRE + PDS`, as the UI shows it, counts each discipline once |
| assignment weight, per class | peso da atribuição | `(W_cp)` |
| average assignment weight | peso anual médio | report shows `(W_p)` |
| preassignment | pré-atribuição | the class's `Professor pré-atribuído` cell |
| objective 1 | satisfação global | stage label, `model.py` |
| objective 2 | equilíbrio da satisfação | |
| objective 3 | fragmentação global | |
| objective 4 | equilíbrio da fragmentação | |
| solver | otimizador | |
| stage | etapa | |
| run | execução | |
| bound | limite | |
| gap | gap | kept in English, as the monografia does |
| relaxation factor | fator de relaxação | never "relaxamento" |
| sheet | planilha | |
| record / row | registro | |
| slack | folga | the share a stage may give up, `1 - fator` |
| bulk import | Importar tudo | the header button and its dialog |
| solver status | ótima, viável, inviável, avaliada, interrompida, pulada, pendente, em execução | display only: `utils/statusLabels.ts` maps them, the values stay English |

A model symbol already shown in a label stays exactly as it is — never translated, never
re-lettered (`TO_p` does not become `CHE_p`). Labels that carry no symbol do not gain one.

Portuguese runs 20-30% longer than English, so a new string is also a layout change: check
it at 1366px before calling it done.

## Running the Application

```bash
./run.sh up          # or just ./run.sh
./run.sh dev up      # same, with hot reload
./run.sh status      # what is running, and whether the interface answers
./run.sh help        # every command
```

Each step shows one progress line; the build and server output goes to `atridis-run-<uid>.log` in
the temp directory, and a failed step prints the log's last lines. `-v` streams it all to
the terminal instead.

The `dev` prefix switches to `docker-compose.dev.yaml`, which runs the Vite dev server and
mounts both source trees.

## Accessing the Application

```text
http://localhost:8000        # ./run.sh up
http://localhost:8080        # ./run.sh dev up
```

The API container publishes no host port. Nginx serves the frontend and reverse-proxies
`/api/` to it, so the browser only ever talks to one origin. The same `ui/nginx.conf` caps
uploads at 10 MB and sends the usual hardening headers (`X-Frame-Options`, a
`Content-Security-Policy` that allows only the app's own origin plus Google Fonts, and so
on). The dev compose file publishes Redis for inspection, bound to `127.0.0.1` only.

## Solving

A solve runs for as long as its budget allows, so `/solve` does not answer with a result. It
validates the uploaded sheets, queues the run and returns `202` with a `job_id`. CP-SAT
blocks, so the run happens off the event loop, behind a semaphore that admits two at a time —
each one pins a CPU for its whole budget. Up to four more wait behind them; past that
`/solve` answers `429` rather than queue a run nobody would wait for.

| Endpoint | Does |
| -------- | ---- |
| `POST /solve` | Queues a run. `202` with a `job_id`. An optional `fixed` file pins classes (see below) |
| `GET /solve/status/{job_id}` | The job record: status, live progress, and the result once it is `COMPLETED` |
| `POST /solve/{job_id}/skip` | Ends the stage now running, keeping its best solution |
| `POST /solve/{job_id}/abort` | Ends the whole run, keeping whatever solution it has |
| `POST /solve/{job_id}/watch` | Renews the lease that keeps the run alive |
| `POST /evaluate` | Scores one uploaded solution. Answers in-request |
| `POST /compare` | Benchmarks two or more uploaded solutions. Answers in-request |
| `POST /edit/context` | What the solution editor needs from the uploaded sheets. Answers in-request |
| `GET /health` | `200` when the API reaches Redis, `503` when it does not |

Redis holds four keys per job: the record (`job:{id}`), the live progress
(`job:{id}:progress`) and the pending command (`job:{id}:control`), each on a one-hour TTL,
plus the watch lease (`job:{id}:watch`) on two minutes. Progress is a key of its own on
purpose — the solve thread and the code that writes `COMPLETED` would otherwise
read-modify-write the same value and one of the two would lose.

The frontend polls the status endpoint once a second and draws a band per stage. `progress`
is `null` until the run starts publishing, which is also how a queued job is told from a
running one.

A run only continues while a client keeps its lease renewed. Polling the status endpoint
renews it; so does `POST /solve/{job_id}/watch`, which the frontend calls every 30s so that
opening another page does not end the run. Once the lease lapses the solve aborts itself and
gives up its semaphore slot: a run with no time limit would otherwise keep it until it proved
optimality, and two abandoned ones would take the API's last slot for good.

Skip and abort are cooperative. `PDTFModel` runs each stage in a worker thread and polls the
control key while it waits, so a command lands mid-search instead of at the next stage
boundary. A skip is consumed by the one stage it applies to; an abort is remembered for the
rest of the run, and is honoured while the job is still queued, so a run need not wait for a
slot just to stop. Both keep the best solution found so far — a command landing before any
solution exists at all is the case that fails the job, there being nothing to keep.

The job records outlive the process that made them. At startup the API marks every record
still `PENDING` or `RUNNING` as `FAILED`, saying the API restarted, so a client polling a run
that died with the process gets an answer instead of a progress bar that never moves. The
sweep assumes a single API process — a second one starting would fail the first one's live
runs — which `api/Dockerfile` pins with `--workers 1`.

`SolveControl` (`api/src/model/control.py`) is a `Protocol`, which is what keeps Redis out of
the model: the API passes the publishing implementation, and the CLI takes the default,
`NullControl`, which discards everything and never commands. The tests pass scripted ones,
which is the only way to make a skip land at a chosen moment.

### Editing a solution

The solution editor moves classes between professors and re-solves around the ones the user
pinned. It never asks the API to score a move: `POST /edit/context` (`api/src/edit.py`) sends
everything needed to recompute R3–R7 and the four objectives in the browser. That is each
professor's resolved bounds, whether they are in `P_otm` (`in_objectives`), and each class's
shift, PDS flag, preassignment and positive `W_cp` (`weights`; a pair left out has weight 0).
It also sends `scale`, the factor by which `W_p` is truncated. The figures have to match the
model's, so the browser reads them here and never derives them from the sheets.

A re-solve sends the pins as `fixed`, a multipart file alongside the five sheets, in the
solution CSV layout and read by position like any uploaded solution. A pin forces its `x_cp`
to 1 and does nothing else. It is not a preassignment: `W_cp`, `y_pd`, `N_p` and `P_otm` are
what they would be without it. The pinned class still counts in `N_p`, and pinning a class on
a professor with no minimum load does not put them in the objectives. A request without
`fixed` builds the same model as before the field existed.

A pin that cannot hold on its own is refused with a `422` before the job is queued. The
problems name the line of the `fixed` file but carry no target, since the file is no sheet.
They are `A1` for an unreadable file, a blank or non-integer cell, or a discipline, professor
or class that does not exist. `A2` is a class pinned twice. `PRE` is a preassigned class pinned
to someone else. `R2` is a pair with `W_cp = 0`, with the professor's inactive semester or
missing eligibility as the reason. Every bad line is reported at once.

Pins that each hold but contradict the bounds together surface as a `FAILED` job. The
infeasibility core then names each pin it needs as a `FIX` problem, targeting the class and
the professor, next to the R3–R7 bounds it collides with. The editor finds the class at
position line − 2 in `/edit/context`, which lists classes in `Data` index order. The CLI takes
no pins.

## Validation

Input can be wrong in several different ways, and each way is caught by a different layer.
The layers run in pipeline order and stop at the first one that finds a problem.

**1. Structural** — `DataValidator.validate_structure()`

Column counts, nothing else. Runs before the loader renames columns, because every later read
addresses columns by position. Header *text* is deliberately not checked: a typo or a reworded
header is harmless, a missing or extra column is not.

**2. Cells, rows, cross-sheet references** — `DataValidator.validate()`

Data types, duplicate entity ids, duplicate eligibility columns, preferences pointing at
disciplines or classes that don't exist, eligibility cells outside `{blank, 0, 1}`. Errors are
collected rather than raised one at a time, so one run reports every problem in the input.

**3. Logical (V1–V5)** — `Data._run_logical_validation()`

Runs on derived parameters, so it can only happen after `Data` is built. These catch input
that is *provably* unsolvable:

| Check | Fails when |
| ----- | ---------- |
| V1 | Total minimum teaching load of all professors exceeds total contact hours offered — under-demanded |
| V2 | Total contact hours exceed total professor capacity (min load + max overload) — over-demanded |
| V3 | Some class has no professor at all with `W_cp > 0` |
| V4 | A professor's minimum annual load exceeds the hours of every class they could teach, or they have a minimum load in a semester they are inactive in |
| V5 | Same as V4 per semester, after allowing for their maximum imbalance |

V3 has two messages for the same failure. A class preassigned to a professor who is inactive
that semester also ends up with an all-zero `W_cp` column — rule 1 zeroes the preassigned
professor, rule 2 zeroes everyone else — so it is reported as the preassignment case instead
of the generic one, which would send the reader hunting through the eligibility matrix, where
the mistake is not.

**4. Solver infeasibility** — CP-SAT

Everything V1–V5 cannot see: hard bounds (R3, R4, R5, R6, R7) that are each individually
satisfiable but contradict each other in combination. Only the solver can prove this.

V1–V5 are not required for correctness — CP-SAT would reject the same input. They exist for
message quality. A V4 failure names the professor and the two numbers that conflict; the
solver's alternative is a bare `INFEASIBLE`.

When a stage does end `INFEASIBLE`, `_diagnose_infeasibility` rebuilds R1/R2 with one
assumption literal per R3–R7 bound and reads the unsat core. Each bound in it becomes a problem
on the professor's row, with a fix naming the cell (or the default in *Limites das
restrições*) that relaxes it. The headline depends on how the diagnosis ended: a core asks to
relax one of the listed bounds; bounds that hold on their own point at the relaxation factors
of the earlier stages; a diagnosis that ends with nothing to blame, out of its 10 s or
otherwise, lists what to check by hand. Classes pinned in the solution editor get an
assumption literal each too, so a core can name a pin (`FIX`) next to the bounds it
contradicts, and its headline then asks to unpin a class or relax a bound.

**5. Finished-solution checking** — `SolutionChecker`

Different direction entirely. Layers 1–4 validate *input* on the way to producing a solution.
`SolutionChecker` takes a solution produced somewhere else — typically the coordination's own
spreadsheet, uploaded for comparison — and recomputes R1–R7 against it arithmetically.

This means R1–R7 have **two independent implementations**: CP-SAT constraints in `PDTFModel`,
and plain Python in `SolutionChecker`. They must agree. The checker also catches things the
model structurally cannot produce and therefore never needs to check — an unassigned class
(R1), an ineligible pair (R2), a violated preassignment, a duplicated row, an unknown alias.
Because the assignment is already fixed, it lists every violation at once with the offending
value, instead of the single `INFEASIBLE` a solver returns.

R6 is checked against the default PDS cap and R7 against each professor's own DR cap, the
same bounds the model posts.

**Not validation:** `SolutionEvaluator` scores an external solution on the same four
objectives the solver optimizes, by fixing every `x_cp` to the given assignment and solving
once. Nothing is chosen — the numbers come from the model's own expressions rather than a
parallel hand-written computation that could drift.

### One shape for every problem

Every failure the user can see is a `Problem` (`api/src/utils/problems.py`): a rule code, what
is wrong, how to fix it, and the places in the sheets it is about.

```python
Problem(
    code=Code.S3,
    problem="A coluna 'Nome' está sem valor.",
    fix="Preencha a célula ou remova a linha.",
    targets=(ErrorTarget(sheet=Sheet.PROFESSORS, line=7),),
)
```

Its message is **derived**, never written by hand:

```text
[S3 ] A coluna 'Nome' está sem valor. Em 'Professores', linha 7 do CSV. Preencha a célula ou remova a linha.
```

The location clause is generated from `targets` alone, so a message and the row it points at
cannot drift apart. `fix` is optional, but only for the `AUDIT` family (see below) — a `Problem`
about input the user can edit raises if it names no fix.

An `ErrorTarget` is a row (`line`), a cell (`line` + `column`, eligibility only) or a whole
sheet (neither). Lines count the CSV as the user sees it, so the header is line 1. Eligibility
targets also carry the professor and discipline aliases, because the UI grid is ordered by the
Professors and Disciplines lists, which need not match the eligibility CSV's own order.

### Rule codes

`INPUT` family — the user owns this data, so each of these names an edit:

| Code | Fails when |
| ---- | ---------- |
| S1 | wrong column count or order |
| S2 | duplicate eligibility column header |
| S3 | required cell empty |
| S4 | value is not the required type, or is outside the range the model's variables assume (a discipline of 0 hours, a preference above 10, an active flag other than 0 or 1, a negative or fractional hour cap), or a professor category spelled like an empty cell (`NA`, `NULL`, `None`…) or holding a comma |
| S5 | two rows share an identity |
| S6 | a reference points at something undefined |
| S7 | eligibility cell outside `{blank, 0, 1}` |
| S8 | an uploaded sheet is empty, is not UTF-8, or is not valid CSV — the same failure in a solution file is `A1`, which has no tab to point at |
| S9 | no professor takes part in the objectives — every one is guaranteed no class (no minimum load, no preassignment) or belongs to an excluded category |
| V1–V5 | the logical checks above |

`AUDIT` family — findings about a finished solution, where no single edit would fix them:

| Code | Fails when |
| ---- | ---------- |
| A1 | an uploaded solution or `fixed` file is unreadable — the file itself, or a row that does not resolve |
| A2 | a class appears twice in an uploaded solution or `fixed` file |
| A3 | fewer than two solutions were uploaded for a comparison |
| PRE | an uploaded solution contradicts a preassignment, or a pin moves a preassigned class |
| FIX | a class pinned in the solution editor is part of the infeasibility core |
| R1–R7 | the hard bounds above, checked by `SolutionChecker` or named by the solver's infeasibility core; `R2` also refuses a pin on a pair with `W_cp = 0` |
| GEN | a failure with no rule behind it, for a caller that reports prose of its own |

### Locating an error

The frontend turns each target into a button that opens the right tab and lands on the row,
the cell, or the sheet (`ui/src/utils/errorLocation.ts`, rendered by
`ui/src/components/ProblemList.tsx`). A problem with two targets gets two buttons: V3's
preassignment case points at both the class and the professor whose active flag is wrong, and
R2 points at both the class and the eligibility cell whose tick is missing.

### Errors over HTTP

All exceptions inherit `PDTFModelError`, carry a tag and may carry problems. Each also carries
two texts: `message`, in English, is what `str()` tags and the logs and CLI print;
`user_message`, in pt-BR, is the only one that reaches the client. `app.py` maps them onto one
body — `{"detail": {"message": <user_message>, "errors": [<problem>, ...]}}`, where each problem
is serialized with its own derived `message`. `errors` is empty for a failure no sheet is
responsible for, and the frontend then shows `message` alone.

| Exception | Tag | Status |
| --------- | --- | ------ |
| `DataValidationError` | `[DATA ERROR]` | 422 |
| `ModelInfeasibleError` | `[MODEL INFEASIBLE]` | 422 |
| `ModelStateError` | `[MODEL ERROR]` | 409 |
| `SolverTimeLimitError` | `[SOLVER ERROR]` | 408 |
| anything else | — | 500 |

A solve runs in a background job, so its failure never passes through a handler: `run_solver_job`
writes the `user_message` and the same serialized problems into the job's Redis payload instead.

A few refusals happen before any exception of ours is raised, and use the same body with an
empty `errors`:

| Status | When |
| ------ | ---- |
| 400 | `/compare` given fewer than two files, more than four, or two whose names differ only in extension |
| 413 | one upload above 10 MB; nginx caps the whole request at the same figure |
| 422 | a query parameter outside its declared range — a budget of 0, a relaxation factor above 1, `inf`. FastAPI's own message is English, so the handler names only the fields |
| 429 | the solve queue is full |
| 503 | `/health` cannot reach Redis |

## Tests

```bash
cd api && pytest
```

Two styles, for two different jobs, plus one guard on this README.

**Fixture-driven** — `tests/test_datasets.py`. Every directory under `api/data/tests/` is a
complete input dataset (five CSVs). The directory name, `<kind>_<code>[_detail]`, declares the
expected outcome, and the test is parametrized over whatever directories exist — **adding a
dataset adds a test case, with no code change**:

* `invalid_V*` — must fail logical validation with that code and no other
* `malformed_S*` — must fail structural or referential validation with that code and no other
* `infeasible_R*` — passes V1–V5 *on purpose*; the contradiction is only provable by CP-SAT,
  so `solve()` has to run before it raises, and the rules it names must include that code
* anything else — must load and build cleanly

`api/data/default` must load and build as well. The `infeasible_*` datasets and the
`malformed_*` ones for S1, S3, S4 and S5 are `data/default` with one change each, written by
`python -m scripts.build_test_datasets` (from `api/`). Rerun it after importing new data; each
change checks the value it replaces and stops if the import moved it. The `invalid_*` datasets
and `malformed_S6_preference_unknown_class` are small hand-written instances. The Drive sync
never writes to `data/tests`. S2, S7, S8 and S9 have no dataset; the unit tests below cover
them.

**Unit tests**, built on small in-memory datasets with no CSV involved:

* `tests/test_weight_matrix.py` — `W_cp`, the assignment-weight matrix. Its value is decided
  by the first rule that applies: inactive professor → 0; preassigned → 10 to that professor
  and 0 to everyone else; stated preference → that value, floored at 2; preference for a
  sibling class of the same discipline, in either semester → 2; otherwise eligibility (1 or 0). A
  wrong weight never throws — the solver returns `OPTIMAL` for the wrong objective and the
  mistake surfaces as a schedule that merely looks plausible. Hence one test per rung.
* `tests/test_solution_checker.py` — one test per rule, each breaking exactly that rule, plus
  a legal solution that must report nothing.
* `tests/test_preference_integrity.py` — regression tests for the preferences referential
  check. A preference naming a class that isn't offered used to be dropped silently, leaving
  the pair on the bare eligibility weight while the run still reported `OPTIMAL`.
* `tests/test_unassignable_classes.py` — V3, including the preassignment to a professor who is
  inactive that semester, which reports its own message rather than sending the user into the
  eligibility matrix.
* `tests/test_alias_uniqueness.py` — the *order* of the alias checks in `validate()`. A
  duplicate discipline alias also duplicates an eligibility column, and the Disciplines row is
  the one the user can actually fix.
* `tests/test_objective_guards.py` — the guard on the professors the objectives range over:
  with no ordinary professor guaranteed a class, no stage would optimize anything.
* `tests/test_professor_categories.py` — the Professors sheet's category column and the
  run's excluded categories (substitutes, volunteers and externals by default). The category
  alone decides, never the alias; it is compared trimmed and case-insensitively, and an empty
  set leaves every professor in. A code pandas reads as an empty cell, or one holding a comma,
  is refused.
* `tests/test_cli_parser.py` — the `-i` and `-e` flags of `main.py`. A missing input directory
  has to stop as a usage error rather than surface as a missing professors sheet.
* `tests/test_error_reporting.py` — how a failure is stated and where it points: which codes
  carry a fix, how targets render into a location clause, and that a structural failure lands
  in the right place — an empty cell at its own row, a wrong column count at the sheet and no
  row, a bad eligibility cell at line *and* column.
* `tests/test_csv_uploads.py` — `read_sheet_csv` and `read_solution_csv`, which every
  endpoint reads its uploads through. A sheet failure is `S8` with a tab to jump to; a
  solution failure is `A1` naming the file, since a filename is user input and
  `Sheet(filename)` raises. Also the per-file 10 MB cap, refused before the upload is read,
  and the pandas messages that must not leak.
* `tests/test_value_ranges.py` — the numeric ranges the model's variable domains assume: the
  model divides by the smallest eligible class's hours, bounds `W_p` by 10, reads the hour
  caps as integers and sums the minimum loads over both semesters, active or not. Each has to
  fail at the cell, as S4 or V4, not inside the model.
* `tests/test_solver_control.py` — the skip/abort loop in `PDTFModel`, driven by scripted
  controls. Stopping a stage mid-search is the only way to make "skip" deterministic. Also
  that a control which raises (Redis gone) ends the search instead of orphaning it.
* `tests/test_solve_queue.py` — the job lifecycle around the two slots: a queued job that is
  aborted or unwatched gives up its place, the admission counter that backs the `429` and is
  returned even when Redis fails during cleanup, and the startup sweep that fails the records
  a dead process left behind.
* `tests/test_comparison.py` — what `/compare` reports about one bad file among good ones:
  its row says why it failed, a blank encodes as `null` rather than `NaN`, two files that
  differ only in extension are refused, and a bug in the evaluator is not filed as FAILED.
* `tests/test_solve_progress.py` — what `RedisSolveControl` publishes and how it consumes a
  command, against a dict-backed stub. Neither needs a Redis server.
* `tests/test_solve_job_failures.py` — a background job answers through its record, not
  through a status code, so a domain failure has to arrive as FAILED carrying its problems
  rather than as an internal error with nothing to act on.
* `tests/test_stage_reporting.py` — the bound and the two gaps a stage records. The relative
  gap divides by the bound, so a zero or negative one needs its own answer.
* `tests/test_professor_report.py` — the per-professor table: its blanks, since `N_p` and `W_p`
  are not computed for every professor and a zero there would read as a result, and the category
  each row carries, which the distribution charts filter by. Also the global results table,
  which opens with the four default limits so a saved report names its configuration.
* `tests/test_discipline_count.py` — `N_p` leaves preassigned classes out, so a professor whose
  fixed classes already span several disciplines does not set `N_max` for everyone, and leaves
  PDS classes out, as the formulation defines it. The per-professor table adds both
  back as `pre_p` and `PDS_p`, tested in `test_professor_report.py`.
* `tests/test_infeasibility_messages.py` — what an `INFEASIBLE` stage tells the user: the
  bounds in the unsat core, each with the edit that relaxes it, and a headline that differs
  when the diagnosis finds no core.
* `tests/test_edit_context.py` — what `/edit/context` hands the solution editor. The
  browser recomputes R3–R7 and the objectives from it, so each bound, weight and objective
  membership has to be the model's own, and the shift is read by position because the loader
  keeps the source header on that column.
* `tests/test_edit_formulas.py` — a tripwire for the formulas the solution editor repeats in
  TypeScript (`ui/src/utils/edit/`). A Python reference computes loads, `W_p`, the
  `N + PRE + PDS` cell, R3–R7 and the four objectives from `edit_context()` and an assignment
  alone, and must equal the reporter for the solver's own solution, the checker for every
  single move and seeded chains of moves, and the evaluator for the legal ones. When it fails,
  the model, reporter or checker changed: update the editor's twin and the reference together.
  `ui/src/utils/edit/consistency.ts` is the browser-side counterpart.
* `tests/test_fixed_classes.py` — the pins a re-solve sends as `fixed`. A pin is honoured
  without becoming a preassignment: the class still counts in `N_p` and `P_otm` does not move.
  Each bad pin is refused by line before anything is queued, an empty pin set builds the same
  model, and pins the bounds cannot accommodate are named by the infeasibility core, each
  class target pointing at the editor's index for that class.
* `tests/test_ui_defaults.py` — `ui/src/defaults.json` against `SolverDefaults`. The UI
  cannot import `config.py`, so it repeats the values, and a drift would make the same run
  differ between the CLI and the UI.
* `tests/builders.py` — the row and `Data` factories the unit tests import. Deliberately *not*
  named `conftest.py`: it defines no pytest fixtures, and the tests import from it explicitly.

The overlap between `test_datasets.py` and `test_solution_checker.py` is intentional.
R3/R4/R5/R6/R7 are reached from both sides, which cross-validates the model's constraints
against the checker's independent implementation of the same rules.

**The README guard** — `tests/test_readme_index.py` fails when the list above and
`api/tests/` disagree in either direction. This section is the only index of the suite, and
without it nothing notices a module renamed out from under the documentation.

## Development

Running the two services directly, without containers:

```bash
cd api
pip install -r requirements-dev.txt     # pulls in requirements.txt
uvicorn app:app --reload --port 8000    # API
python main.py                          # one-off CLI solve of data/default
python main.py -i data/tests/invalid_V1 # ...of another directory of CSVs
python main.py -e S V                   # exclude only these categories; bare -e excludes none

cd ui
npm install
npm run dev
```

Checks, all run in CI on pull requests and pushes to `main`:

```bash
cd api && ruff check . && mypy src app.py main.py && pytest
cd ui  && npm run lint && npm run build
```

### Comments and docstrings

Both style guides are Google's, and they differ on purpose — Python documents the API,
TypeScript leans on the type system:

* [Google Python Style Guide §3.8 — Comments and Docstrings](https://google.github.io/styleguide/pyguide.html#s3.8-comments-and-docstrings)
* [Google TypeScript Style Guide — Comments and Documentation](https://google.github.io/styleguide/tsguide.html#comments-and-documentation)
* [Index of all Google style guides](https://google.github.io/styleguide/)

**`api/`** — `src/`, `app.py`, `main.py`, `tests/` and `scripts/`. Every file opens with a
module docstring. The summary sits on the same line as the opening `"""`, with a blank line
before any body. §3.8.1 caps that summary at 80 columns; as a house rule we hold every
comment and docstring line to the same 80, enforced by ruff's `W505` through
`max-doc-length`. Code keeps the project's own 100-column limit: `W505` counts only
standalone comments and strings, so the two limits coexist and no code needs reflowing to
satisfy the prose rule. A docstring is required where the function is part of the public
API, is non-trivial in size, or has non-obvious logic; attribute-only `__init__`s and short
obvious helpers take none. `Args:` / `Returns:` / `Raises:` describe meaning and constraints,
never types — `mypy` already checks those, and restating them is noise. `Raises:` in
particular must match what the function actually raises. Classes holding state carry an
`Attributes:` section; `Data` is the exception, since its parameters are documented at their
assignments in `_build_params()` under the thesis notation, and duplicating twenty entries in
the class docstring would only let the two drift.

**`ui/`** — no column limit is imposed; the TypeScript guide states none, and comments follow
the prevailing width of the file. The guide's split is by audience: "Use `/** JSDoc */`
comments for documentation, i.e. comments a user of the code should read. Use `// line
comments` for implementation comments, i.e. comments that only concern the implementation of
the code itself." On top of that, as house rules, we do not put types in JSDoc — no
`@param {string}` — since TypeScript already carries them and `npm run lint` checks them, and
a JSDoc goes on an exported symbol only where a caller needs something the name and signature
do not already say.

**Both** — inline comments record only what the code cannot say: a decision, a trap, a
measured constant. Never narrate the line below. A comment that merely repeats the identifier
is worse than no comment. Some comments are load-bearing and stay whatever their length: the
thesis notation markers in `model.py` and `data.py` — `R1`–`R7`, `V1`–`V5` —
are the map between the monograph and the code; so are the `+2` CSV line convention on both
sides, why `R2` is enforced structurally, why `W_min`/`N_max` are equalities, the
`W_cp` rule order, and the CP-SAT `SCALE` factor. Where one of those is an aligned table, it
is re-aligned to fit 80 rather than wrapped across lines. §3.8.2 also asks for licence
boilerplate in every file; this repo carries none and wants none.

Tests deviate: their names are full sentences and serve as the documentation, so no docstring
is *added* to a test function. The module docstrings stay, as do the function docstrings
already there recording why a case matters — both follow the same rules as the rest.

