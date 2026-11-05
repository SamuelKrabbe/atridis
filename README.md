# Atridis

Assigns classes to professors for the FACOM/UFMS coordination. A CP-SAT model (Google
OR-Tools) respects each professor's load limits and the institution's rules, then maximizes
satisfaction with the assignment and keeps the number of distinct disciplines per professor
low. The interface is in Portuguese; the code and these docs are in English.

## Quick start

```bash
./run.sh              # build and start everything, then open http://localhost:8000
./run.sh dev up       # same with hot reload, on http://localhost:8080
./run.sh help         # every command
```

Linux (apt, dnf, yum, zypper, pacman or apk) or macOS (Homebrew). Nothing else to install:
the script installs Docker or Podman if neither is there, and asks which one to use if both are.

In the browser, load the five sheets (or *Importar tudo*), then *Executar otimizador*. A
finished run can be exported, compared with other solutions, or edited by hand and
re-optimized around the classes you pin.

## How it works

```text
CSV sheets ──▶ DataLoader ──▶ Data ──▶ PDTFModel ──┬──▶ Reporter    output tables
               S1–S8          V1–V5    4 stages    ├──▶ Checker     R1–R7 on an external solution
                                                   └──▶ Evaluator   scores an external solution
```

`Data` validates the sheets and derives the model's parameters, notably `W_cp`, the weight of
giving class `c` to professor `p`. `PDTFModel` enforces the hard rules R1–R7 and optimizes four
objectives in order: satisfaction, satisfaction balance, fragmentation, fragmentation balance.
The details are in [The model](docs/model.md).

## Layout

```text
api/          FastAPI + OR-Tools, Python 3.13         api/README.md
ui/           React 19 + TypeScript + Chakra UI 3     ui/README.md
docs/         how the system works, in depth          (index below)
experimentos/ chapter 5 experiment runs               experimentos/README.md
run.sh        build, start and stop the stack (Docker or Podman)
```

## Documentation

| Read | When you need |
| ---- | ------------- |
| [The model](docs/model.md) | the rules R1–R7, the objectives, the stages and their relaxation factors |
| [Language](docs/language.md) | to write any text a user reads (pt-BR), and the glossary |
| [Solving](docs/solving.md) | the API endpoints, the async job lifecycle, skip and abort, and editing a solution |
| [Validation and errors](docs/validation.md) | the rule codes, what each layer checks, and how an error reaches the screen |
| [Testing](docs/testing.md) | to run the tests, add a dataset, or find which test covers what |
| [Development](docs/development.md) | to run the services without containers, deploy, or follow the comment rules |

## Checks

```bash
cd api && ruff check . && mypy src app.py main.py && pytest
cd ui  && npm run lint && npm test && npm run build
```

All run in CI on pull requests and on pushes to `main`.
