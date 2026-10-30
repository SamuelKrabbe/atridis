# Atridis — Backend

FastAPI + OR-Tools CP-SAT, Python 3.13. Two entry points over the same `src/`: `app.py` for
HTTP and `main.py` for a one-off solve from the terminal.

See the [root README](../README.md) for the problem description, the
[pipeline](../README.md#pipeline), the [validation rules](../README.md#validation) and the
[test suite index](../README.md#tests).

## Layout

```text
src/
├── data/             loading, validation, derived parameters
│   ├── loader.py     CSVs to DataFrames
│   ├── validator.py  structural, referential and logical (V1–V5) checks
│   ├── data.py       the validated instance and its derived params
│   └── constants.py  every domain string; no hardcoded ones elsewhere
├── model/
│   ├── model.py      the CP-SAT model, R1–R7, the four lexicographic stages
│   ├── checker.py    recomputes R1–R7 over an external solution
│   ├── evaluator.py  scores an external solution
│   ├── reporter.py   the output tables
│   └── control.py    skip and abort, as CP-SAT callbacks
├── utils/            exceptions, logging, problems, export, CLI parser
├── api_deps.py       uploads to a validated Data, shared by the endpoints
├── config.py         data defaults and the per-stage SolveSettings
├── edit.py           what the solution editor reads, and the pins it sends
└── solve_progress.py Redis side of a running solve
```

`/solve` answers `202` with a `job_id`; the result is polled from
`/solve/status/{job_id}`, and `/solve/{job_id}/skip` and `/abort` steer the run. Two runs
execute at once and four more may wait; a fuller queue is a `429`. `/evaluate`,
`/compare` and `/edit/context` are synchronous. The whole lifecycle, the Redis keys and the
startup sweep are in [Solving](../README.md#solving); the pins `/solve` takes as `fixed`, in
[Editing a solution](../README.md#editing-a-solution).

## Development

```bash
pip install -r requirements-dev.txt     # pulls in requirements.txt
uvicorn app:app --reload --port 8000    # API; needs Redis for /solve
python main.py                          # CLI solve of data/default
python main.py -i data/tests/invalid_V1 # ...of another directory of CSVs
python main.py -e S V                   # exclude only these categories
```

Copy `example.env` to `.env` to override `ALLOWED_ORIGINS` or `REDIS_URL`.

## Commands

| Command | Does |
| ------- | ---- |
| `pytest` | The whole suite; no Redis and no solver run needed |
| `ruff check .` | Lint, 100 columns for code and 80 for prose (`W505`) |
| `mypy src app.py main.py` | Type check |

All three run in CI on pull requests and pushes to `main`.

## Language

User-facing strings are pt-BR — validation messages, report column names, exported headers.
Code, comments, docstrings, log lines and payload keys are English. The rule and the glossary
are in the [root README](../README.md#language). Report column names are payload keys the UI
indexes by exact string: rename both sides in the same commit.
