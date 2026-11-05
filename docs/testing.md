# Testing

```bash
cd api && pytest      # no Redis and no long solver run needed
cd ui  && npm test    # Vitest, in Node, no browser
```

Both run in CI. The API suite has two styles: datasets, which run the whole pipeline on real
CSVs, and unit tests on small in-memory instances. The UI suite covers the solution editor's
pure logic.

## Datasets

`tests/test_datasets.py` is parametrized over every directory in `api/data/tests/`, each a
complete input (five CSVs). The name, `<kind>_<code>[_detail]`, declares the outcome, so
**adding a directory adds a test case**:

| Prefix | Must |
| ------ | ---- |
| `invalid_V*` | fail logical validation with that code and no other |
| `malformed_S*` | fail structural or referential validation with that code and no other |
| `infeasible_R*` | pass V1–V5 on purpose, then make `solve()` raise naming that rule |
| anything else | load and build cleanly |

`api/data/default` must load and build as well. The `infeasible_*` datasets and the
`malformed_*` ones for S1, S3, S4 and S5 are `data/default` with one change each, written by
`python -m scripts.build_test_datasets` (from `api/`). Rerun it after importing new data; each
change checks the value it replaces and stops if the import moved it. The `invalid_*` datasets
and `malformed_S6_preference_unknown_class` are small and hand-written. The Drive sync never
writes to `data/tests`. S2, S7, S8 and S9 have no dataset; unit tests cover them.

## Unit tests

They build their instances with the row and `Data` factories in `tests/builders.py`, imported
explicitly. It is not `conftest.py` because it defines no pytest fixtures. Test names are full
sentences; read them for the cases.

### The model

* `tests/test_weight_matrix.py` — one test per rung of the `W_cp` ladder
  ([The model](model.md#the-weight-matrix)), since a wrong weight never raises.
* `tests/test_solution_checker.py` — one test per rule, each breaking exactly that rule, plus
  a legal solution that must report nothing. It overlaps `test_datasets.py` on purpose: R3–R7
  reached from both sides cross-validate the model against the checker.
* `tests/test_discipline_count.py` — `N_p` leaves preassigned and PDS classes out; the
  per-professor table adds them back as `pre_p` and `PDS_p`.
* `tests/test_objective_guards.py` — with no ordinary professor guaranteed a class, no stage
  would optimize anything, so the build stops with S9.
* `tests/test_infeasibility_messages.py` — what an `INFEASIBLE` stage tells the user: the
  bounds in the unsat core, each with its fix, and a different headline when there is no core.
* `tests/test_fixed_classes.py` — the pins a re-solve sends as `fixed`: honoured without
  becoming preassignments, refused by line before anything is queued, a file with no rows
  refused, an empty set builds the same model, and pins the bounds cannot hold are named by
  the core, on the class whose `/edit/context` line the editor matches.
* `tests/test_edit_formulas.py` — the tripwire for the formulas the editor repeats in
  TypeScript (`ui/src/utils/edit/`). A Python reference computes loads, `W_p`, the
  `N + PRE + PDS` cell, R3–R7 and the objectives from `edit_context()` alone, and must equal
  the reporter, the checker on every single move and seeded chains of moves, and the evaluator
  on the legal ones. When it fails, update the editor's twin and the reference together.

### Input and validation

* `tests/test_preference_integrity.py` — a preference naming a class not offered is refused;
  it used to be dropped silently while the run still reported `OPTIMAL`.
* `tests/test_unassignable_classes.py` — V3, including its own message for a class
  preassigned to an inactive professor.
* `tests/test_alias_uniqueness.py` — the order of the alias checks: a duplicate discipline
  alias also duplicates an eligibility column, and the Disciplines row is the one to fix.
* `tests/test_value_ranges.py` — the numeric ranges the model's variable domains assume, each
  refused at the cell as S4 or V4 rather than failing inside the model.
* `tests/test_professor_categories.py` — the category column and the excluded categories: the
  category alone decides, trimmed and case-insensitive; a value pandas reads as empty, or one
  holding a comma, is refused.
* `tests/test_csv_uploads.py` — `read_sheet_csv` and `read_solution_csv`: `S8` with a tab to
  jump to, `A1` naming the file, the 10 MB cap before reading, and no pandas message leaking.
* `tests/test_error_reporting.py` — which codes carry a fix, how targets render into a
  location clause, and that structural failures point at the right row, sheet or cell.

### Solving and the API

* `tests/test_solver_control.py` — skip and abort in `PDTFModel`, driven by scripted
  controls, and a control that raises (Redis gone) ending the search instead of orphaning it.
* `tests/test_solve_queue.py` — the two slots: a queued job aborted or unwatched gives up its
  place, the admission counter behind the `429` survives a Redis failure in cleanup, the
  startup sweep fails what a dead process left, and polling renews the lease of a live job
  only.
* `tests/test_solve_progress.py` — what `RedisSolveControl` publishes and how it consumes a
  command, against a dict-backed stub.
* `tests/test_solve_job_failures.py` — a domain failure in a background job arrives as FAILED
  with its problems, not as an internal error.
* `tests/test_stage_reporting.py` — the bound and the two gaps a stage records, including a
  zero or negative bound.
* `tests/test_professor_report.py` — the per-professor table's blanks (a zero there would read
  as a result) and categories, and the global table opening with the four default limits.
* `tests/test_comparison.py` — `/compare` with one bad file among good ones: its row says why,
  a blank encodes as `null`, names differing only in extension are refused, and an evaluator
  bug is not filed as FAILED.
* `tests/test_edit_context.py` — what `/edit/context` hands the editor: the model's own
  bounds, weights and objective membership, and the shift read by position.
* `tests/test_cli_parser.py` — `main.py`'s `-i` and `-e`; a missing input directory is a usage
  error.

### Guards on drift

* `tests/test_ui_defaults.py` — `ui/src/defaults.json` must equal `SolverDefaults`, so a run
  is the same from the CLI and the UI.
* `tests/test_editor_report_columns.py` — every report header and row name the editor's
  consistency check reads (`ui/src/utils/edit/reportColumns.json`) must exist in the
  Reporter's tables, or the editor would flag every professor as missing.
* `tests/test_docs_index.py` — this page must name every module in `api/tests/`, and none that
  is gone.

## UI

Vitest runs the `*.test.ts` files beside the code, in Node with no DOM. They cover what the
formula tripwire cannot: `ui/src/utils/edit/history.test.ts` (undo, redo, and which pins an
op records, so undoing a move never drops a pin set before it), `draft.test.ts` (a saved
draft that no longer fits the instance is discarded and reported, an older draft still loads,
the setup page's summary is read without the draft), `pins.test.ts` (a `FIX` problem names its
class by line) and `ui/src/utils/solveJob.test.ts` (which command is still pending, and what a
`FAILED` record reports).
