# Atridis — Frontend

React 19 + TypeScript + Chakra UI 3, built with Vite. Single page, tab-switched, no router.

See the [root README](../README.md) for what the system does and how to run the whole stack,
and [docs/](../docs/) for how the model and the API work.

## Layout

```text
src/
├── App.tsx           single page, switches between tabs
├── DataContext.tsx   shared state across tabs
├── main.tsx          entry point
├── api/client.ts     every call to the API, and the shapes they take
├── components/       shared widgets; results/ holds the report tables and charts, edit/ the solution editor
├── pages/            one per tab
├── hooks/            useData, usePersistentState, useColorMode, useRunOutcome, useDatasetReadiness,
│                     useSolveJobPolling, useReoptimization, useElementWidth, useStableCallback,
│                     and the editor's useEditorHistory, usePaneWidths, useEditorShortcuts, useSnackbar
├── theme/
├── types/
├── utils/
└── assets/
```

`@` is aliased to `src/`.

## The three run pages

`SolverSetupPage`, `EvaluationPage` and `ComparisonPage` all do the same three things: send
the five sheets somewhere, wait, then show a result or a list of problems to jump to. Each
part of that lives in one place rather than three.

`api/client.ts` owns every request. It serializes the five sheets and the constraint bounds
the same way for all three endpoints, so a sixth sheet is added once. A non-OK response
becomes an `ApiError` carrying the API's own problems, which is what lets a page treat a
network drop and a rejected upload through one `catch`.

`useRunOutcome(prefix)` holds the result, the failure and the scroll-to-result behaviour,
keyed in `sessionStorage` so a tab switch — which unmounts the page — does not throw away a
finished run. `useDatasetReadiness(key)` answers whether the loaded data is complete enough
to send, and whether the notice about it should be on screen yet.

## Solver run

`SolverSetupPage` submits through `submitSolve`, gets a `job_id` back and polls
`fetchSolveStatus` once a second — often enough that a stage boundary never sits stale on
screen, while `SolveProgress` interpolates the bar between polls and gives each objective a
band of its own. The same component carries the skip and abort buttons, which go through
`commandSolve`; see [Solving](../docs/solving.md) for what the API does with them.

The job id lives in `sessionStorage`, so switching to another tab and back, or reloading,
rejoins a solve still running rather than losing it — App.tsx unmounts the page on every
switch. Evaluation and Comparison drop their own storage keys on a reload instead, since the
files they were given do not survive one.

## Solution editor

"Editar solução", on a finished solve, opens `components/edit/SolutionEditor.tsx`. Start with
its top-of-file comment: it maps every component and where each piece of state lives. The
state itself is in `EditorWorkspace.tsx` and the `useEditor*` hooks it calls. What
the API side does (`POST /edit/context`, the `fixed` upload, the `FIX` problem) is in
[Editing a solution](../docs/solving.md#editing-a-solution).

The editor never asks the API to score a move. `utils/edit/` recomputes everything in the
browser from the context and the current assignment: `stats.ts` the loads, `W_p`, the
`N + PRE + PDS` cell, R3–R7 and the four objectives; `candidates.ts` who could take a class;
`history.ts` the undo stack and the pins. These are plain functions with no React in them,
so they are the place to read, and to change, a rule.

Every rule therefore exists twice, once in the solver (`PDTFModel`, `SolutionReporter`,
`SolutionChecker`) and once here, and two guards keep the copies equal:

* `api/tests/test_edit_formulas.py` holds a Python transcription of `stats.ts` equal to the
  reporter, the checker and the evaluator on hundreds of perturbed solutions. It fails in CI
  when the solver's side changes.
* `utils/edit/consistency.ts` runs on every editor opening: the browser's figures for the
  untouched solution must equal the solve's own reports, or a red banner says the editor's
  numbers cannot be trusted, and the mismatch goes to the console.

So changing a rule, a bound or an objective is three edits in one commit: the solver, the
TypeScript in `utils/edit/`, and `reference()` in the tripwire test. Rounding follows
Python's `round` (`roundHalfEven` in `format.ts`); `Math.round` or `toFixed` alone disagree
with the reports on a few values in a thousand.

The editor edits the solution of one run against the data that run was sent, however the
tables have changed since. At submit, `SolverSetupPage` keeps a `SolveSnapshot` of the
payload in memory and writes `RunMeta` (job id, a fingerprint of the payload, the stage
settings) to `sessionStorage` as `solver_run_meta`. After a reload the snapshot is gone, so
the editor rebuilds it from the current tables and opens only if their fingerprint still
matches. Other keys: the draft is `edit_draft_<jobId>` in `sessionStorage`, so leaving the
editor keeps it and a new solve starts fresh, with its few-byte summary for the setup page
beside it as `edit_draft_summary_<jobId>`; the pane widths are `atridis-editar-paineis`
in `localStorage`.

"Reotimizar o resto" (`hooks/useReoptimization.ts`) re-submits that snapshot with the pinned
classes as the `fixed` CSV and polls through the same `useSolveJobPolling` the setup page
uses. The result is a proposal (`ReoptimizeDialog`); accepting it applies every changed
class as one undoable step.

Speed matters here: the users include slower machines, and the editor redraws on every
hovered candidate. Three habits keep it responsive, and a change that breaks one shows up as
lag rather than as a failure. `allStats` reuses the object of every professor a change did
not touch, and the panes and rows are `memo`ized on those objects, so a move re-renders only
what it moved; a card or row handed the whole assignment would re-render on every move.
Every handler a pane receives is stable (`useStableCallback`), since a new function each
render defeats the `memo`. Long lists (`ProfessorList`'s rows) are plain
elements styled by one `css` block, because resolving Chakra style props per row is the
dominant cost. Info notices go to the editor's own `Snackbar`, one at a time; errors and
warnings use the app's toaster.

The tripwire covers the formulas only. The undo and pin logic in `history.ts` and the draft
validation in `draft.ts` have Vitest tests beside them (`*.test.ts`), which run in Node with
no DOM (`draft.test.ts` stubs `sessionStorage`), so keep React out of `utils/edit/`.

## Comparison

`ComparisonPage` names each solution after its file, minus the extension, and the API
refuses two that share a name. The global table is transposed, one metric per row, read
down `GLOBAL_METRICS`; a solution that broke a hard rule shows `FAILED` and, in the `Motivo`
row, why, and is left out of the per-professor table. That table's columns arrive as
`<Métrica> [<solução>]` and are split back by `splitProfessorColumn`, which matches on the
known metric names so a solution name holding a bracket survives.

## Defaults

`src/defaults.json` holds what a fresh browser starts with: the constraint bounds, the stage
budgets and relaxation factors, and the professor categories. It repeats `SolverDefaults`
from `api/src/config.py`, which the UI cannot import, and `api/tests/test_ui_defaults.py`
fails when the two drift apart, so the CLI and the UI run alike.

Everything a run is set up with lives in `sessionStorage`, one copy per browser tab. The
settings dialog (`SettingsDialog`) is the exception: the categories and the stage budgets
saved there go to `localStorage` and become what every new tab starts with. A saved budget
equal to the system's is stored as none, so a later change to the system default still
reaches that browser.

## Development

```bash
npm install
npm run dev
```

Serves on `http://localhost:8080` — the port is pinned in `vite.config.ts` with
`strictPort`, so startup fails rather than sliding to another port. `/api/*` is proxied to
`VITE_API_PROXY_TARGET`, defaulting to `http://localhost:8000`, with the `/api` prefix
stripped before forwarding.

Set `ANALYZE=true` to add the rollup bundle visualizer to a build; it's opt-in because it
writes `stats.html` and opens a browser.

## Commands

| Command | Does |
| ------- | ---- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | `tsc -b` then a production build into `dist/` |
| `npm run lint` | ESLint over the project |
| `npm test` | Vitest, once, over every `*.test.ts` |
| `npm run preview` | Serve the built `dist/` locally |

`lint`, `test` and `build` run in CI on pull requests and pushes to `main`.

## Production

`Dockerfile` builds `dist/` and serves it from nginx, which also reverse-proxies `/api/` to
the API container (`nginx.conf`). The container listens on port 80; compose publishes it.
