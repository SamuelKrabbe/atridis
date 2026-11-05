# Validation and errors

Input can be wrong in several ways, and each is caught by a different layer. The layers run
in pipeline order and stop at the first that finds a problem. Every failure then reaches the
user in one shape, a `Problem`, that names the rule, the fix and the place in the sheets.

## Rule codes

`INPUT` family: the user owns this data, so each names an edit.

| Code | Fails when |
| ---- | ---------- |
| S1 | wrong column count or order |
| S2 | duplicate eligibility column header |
| S3 | required cell empty |
| S4 | value is not the required type, or is outside the range the model's variables assume (a discipline of 0 hours, a preference above 10, an active flag other than 0 or 1, a negative or fractional hour cap), or a professor category spelled like an empty cell (`NA`, `NULL`, `None`…) or holding a comma |
| S5 | two rows share an identity |
| S6 | a reference points at something undefined |
| S7 | eligibility cell outside `{blank, 0, 1}` |
| S8 | an uploaded sheet is empty, is not UTF-8, or is not valid CSV (the same failure in a solution file is `A1`, which has no tab to point at) |
| S9 | no professor takes part in the objectives: every one is guaranteed no class (no minimum load, no preassignment) or belongs to an excluded category |
| V1–V5 | the logical checks below |

`AUDIT` family: findings about a finished solution, where no single edit would fix them.

| Code | Fails when |
| ---- | ---------- |
| A1 | an uploaded solution or `fixed` file is unreadable: the file itself, or a row that does not resolve |
| A2 | a class appears twice in an uploaded solution or `fixed` file |
| A3 | fewer than two solutions were uploaded for a comparison |
| PRE | an uploaded solution contradicts a preassignment, or a pin moves a preassigned class |
| FIX | a class pinned in the solution editor is part of the infeasibility core |
| R1–R7 | the hard bounds ([The model](model.md#rules)), checked by `SolutionChecker` or named by the solver's infeasibility core; `R2` also refuses a pin on a pair with `W_cp = 0` |
| GEN | a failure with no rule behind it, for a caller that reports prose of its own |

## The layers

### 1. Structure: `DataValidator.validate_structure()`

Column counts, nothing else. Runs before the loader renames columns, because every later read
addresses columns by position. Header text is not checked: a reworded header is harmless, a
missing or extra column is not.

Uploads reach this layer through `read_sheet_csv` (`api/src/api_deps.py`), which turns an
empty, non-UTF-8 or unparsable file into `S8`. `read_upload` refuses a file over 10 MB with
`413` before reading it.

### 2. Cells, rows, references: `DataValidator.validate()`

Data types, duplicate ids, duplicate eligibility columns, preferences naming disciplines or
classes that do not exist, eligibility cells outside `{blank, 0, 1}`. Errors are collected,
not raised one at a time, so one run reports every problem in the input.

### 3. Logic, V1–V5: `Data._run_logical_validation()`

Runs on the derived parameters, so only after `Data` is built. It catches input that is
provably unsolvable:

| Check | Fails when |
| ----- | ---------- |
| V1 | Total minimum load of all professors exceeds the total hours offered (under-demanded) |
| V2 | Total hours exceed total professor capacity, minimum load plus maximum overload (over-demanded) |
| V3 | Some class has no professor with `W_cp > 0` |
| V4 | A professor's minimum annual load exceeds the hours of every class they could teach, or they have a minimum load in a semester they are inactive in |
| V5 | Same as V4 per semester, after allowing for their maximum imbalance |

CP-SAT would reject the same input; V1–V5 exist for the message. A V4 failure names the
professor and the two numbers that conflict, where the solver says only `INFEASIBLE`.

V3 has two messages. A class preassigned to a professor inactive that semester also ends up
with an all-zero `W_cp` column (weight rule 1 zeroes that professor, rule 2 everyone else), so
it is reported as the preassignment case. The generic message would send the user into the
eligibility matrix, where the mistake is not.

### 4. Solver infeasibility: CP-SAT

Bounds (R3–R7) that each hold alone but contradict each other. Only the solver can prove
this.

When a stage ends `INFEASIBLE`, `_diagnose_infeasibility` rebuilds R1/R2 with one assumption
literal per R3–R7 bound, and one per pinned class, and reads the unsat core. Each bound in it
becomes a problem on the professor's row, with a fix naming the cell (or the default in
*Limites das restrições*) that relaxes it; each pin becomes a `FIX`. The headline depends on
how the diagnosis ended:

* a core: relax one of the listed bounds, or unpin a class;
* bounds that hold on their own: the relaxation factors of the earlier stages;
* nothing to blame, out of its 10 s or otherwise: a list of what to check by hand.

### 5. Finished solutions: `SolutionChecker`

The other direction. Layers 1–4 check input on the way to a solution; `SolutionChecker` takes
a solution made elsewhere (usually the coordination's own spreadsheet, uploaded for
comparison) and recomputes R1–R7 against it arithmetically.

R1–R7 therefore have two independent implementations, the CP-SAT constraints in `PDTFModel`
and plain Python in `SolutionChecker`, and they must agree. The checker also catches what the
model cannot produce: an unassigned class (R1), an ineligible pair (R2), a broken
preassignment, a duplicated row, an unknown alias. The assignment is fixed, so it lists every
violation at once with the offending value. R6 is checked against the default PDS cap and R7
against each professor's own cap, the same bounds the model posts.

`SolutionEvaluator` is not validation: it scores an external solution on the four objectives
by fixing every `x_cp` to the given assignment and solving once, so the numbers come from the
model's own expressions.

## One shape for every problem

Every failure the user sees is a `Problem` (`api/src/utils/problems.py`):

```python
Problem(
    code=Code.S3,
    problem="A coluna 'Nome' está sem valor.",
    fix="Preencha a célula ou remova a linha.",
    targets=(ErrorTarget(sheet=Sheet.PROFESSORS, line=7),),
)
```

Its message is derived, never written by hand:

```text
[S3 ] A coluna 'Nome' está sem valor. Em 'Professores', linha 7 do CSV. Preencha a célula ou remova a linha.
```

The location clause comes from `targets` alone, so a message and the row it points at cannot
drift apart. `fix` may be omitted only in the `AUDIT` family; a `Problem` about input the user
can edit raises if it names no fix.

An `ErrorTarget` is a row (`line`), a cell (`line` + `column`, eligibility only) or a whole
sheet (neither). Lines count the CSV as the user sees it, header included, so line = index + 2
(`Data.csv_line`). Eligibility targets also carry the professor and discipline aliases,
because the UI grid follows the Professors and Disciplines lists, not the eligibility CSV's
order.

The frontend turns each target into a button that opens the right tab and lands on the row,
the cell or the sheet (`ui/src/utils/errorLocation.ts`, rendered by
`ui/src/components/ProblemList.tsx`). A problem with two targets gets two buttons: V3's
preassignment case points at the class and at the professor whose active flag is wrong; R2 at
the class and at the eligibility cell missing its tick.

## Errors over HTTP

All exceptions inherit `PDTFModelError`, carry a tag and may carry problems. Each has two
texts: `message`, in English, for `str()`, the logs and the CLI; and `user_message`, in pt-BR,
the only one that reaches the client. `app.py` maps them onto one body,
`{"detail": {"message": <user_message>, "errors": [<problem>, ...]}}`, each problem serialized
with its derived message. `errors` is empty for a failure no sheet is responsible for, and the
frontend then shows `message` alone.

| Exception | Tag | Status |
| --------- | --- | ------ |
| `DataValidationError` | `[DATA ERROR]` | 422 |
| `ModelInfeasibleError` | `[MODEL INFEASIBLE]` | 422 |
| `ModelStateError` | `[MODEL ERROR]` | 409 |
| `SolverTimeLimitError` | `[SOLVER ERROR]` | 408 |
| anything else | | 500 |

A solve runs in a background job, so its failure never passes through a handler:
`run_solver_job` writes the `user_message` and the same problems into the job's Redis record.

Some refusals happen before any of our exceptions, with the same body and an empty `errors`:

| Status | When |
| ------ | ---- |
| 400 | `/compare` given fewer than two files, more than four, or two whose names differ only in extension |
| 413 | one upload above 10 MB; nginx caps the whole request at the same figure |
| 422 | a query parameter outside its declared range (a budget of 0, a relaxation factor above 1, `inf`); FastAPI's own message is English, so the handler names only the fields |
| 429 | the solve queue is full |
| 503 | `/health` cannot reach Redis |
