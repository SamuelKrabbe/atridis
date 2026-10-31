# Development

## Running the stack

```bash
./run.sh              # build and start, same as ./run.sh up
./run.sh dev up       # Vite dev server and both source trees mounted, for hot reload
./run.sh status       # what is running, and whether the interface answers
./run.sh logs api     # follow one service's logs
./run.sh down         # stop and remove the containers
./run.sh help         # every command and option
```

Each step shows one progress line. Build and server output goes to `atridis-run-<uid>.log` in
the temp directory, and a failed step prints its last lines; `-v` streams everything to the
terminal instead.

There are three services: `redis` (backs the async `/solve` jobs), `api` and `ui`. Only `ui`
publishes a host port, `:8000` (`docker-compose.yaml`) or `:8080` (`docker-compose.dev.yaml`).
Its nginx serves the built frontend and reverse-proxies `/api/` to the API container, so the
browser only talks to one origin. The same `ui/nginx.conf` caps a request at 10 MB and sends
hardening headers (`X-Frame-Options`, a `Content-Security-Policy` allowing only the app's own
origin plus Google Fonts, and so on). The dev compose file also publishes Redis for
inspection, bound to `127.0.0.1`.

The API must run as a single process (`--workers 1` in `api/Dockerfile`); see
[Solving](solving.md#restarts).

## Without containers

```bash
cd api
pip install -r requirements-dev.txt     # pulls in requirements.txt
uvicorn app:app --reload --port 8000 --root-path /api    # API; /solve needs Redis
python main.py                          # one-off CLI solve of data/default
python main.py -i data/tests/invalid_V1 # ...of another directory of CSVs
python main.py -e S V                   # exclude only these categories; bare -e excludes none

cd ui
npm install
npm run dev                             # :8080, proxies /api/* to :8000
```

`api/README.md` and `ui/README.md` describe each side's layout and commands.

## Checks

```bash
cd api && ruff check . && mypy src app.py main.py && pytest
cd ui  && npm run lint && npm test && npm run build
```

All run in CI on pull requests and on pushes to `main`. See [Testing](testing.md).

## Comments and docstrings

Both sides follow Google's style guides:
[Python §3.8](https://google.github.io/styleguide/pyguide.html#s3.8-comments-and-docstrings)
and [TypeScript](https://google.github.io/styleguide/tsguide.html#comments-and-documentation).
Python documents the API; TypeScript leans on the type system.

**Both.** A comment says only what the code cannot: a constraint, a trap, an invariant a
reader would break, a measured constant. Never narrate the line below, and never how the code
got this way. Some comments are load-bearing whatever their length: the thesis notation
markers in `model.py` and `data.py` (`R1`–`R7`, `V1`–`V5`) map the monografia to the code, as
do the `+2` CSV line convention, why `R2` is structural, why `W_min`/`N_max` are equalities,
the `W_cp` rule order and the CP-SAT `SCALE` factor. No licence boilerplate.

**`api/`.** Every file opens with a module docstring, its summary on the same line as the
opening `"""`. Comments and docstrings stay within 80 columns (ruff `W505`, `max-doc-length`);
code keeps the project's 100. A docstring goes on public API, on large functions and on
non-obvious logic, in Google style. `Args:`, `Returns:` and `Raises:` give meaning and
constraints, never types (mypy has those), and `Raises:` matches what the function raises.
Stateful classes carry `Attributes:`, except `Data`, whose parameters are documented at their
assignments in `_build_params()` in the thesis notation.

**`ui/`.** No column limit; follow the file's width. `/** JSDoc */` is for what a caller of the
code should read, `//` for implementation notes. No types in JSDoc. A JSDoc goes on an export,
or on an interface field, only where the name and signature do not already say it.

**Tests.** Names are full sentences and serve as the documentation, so test functions take no
docstring. Module docstrings stay, as do function docstrings recording why a case matters.
