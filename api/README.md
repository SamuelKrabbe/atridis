# Atridis — Backend

FastAPI + OR-Tools CP-SAT, Python 3.13. Dois pontos de entrada sobre o mesmo `src/`: `app.py`
(HTTP) e `main.py` (resolução avulsa pelo terminal). Endpoints e o ciclo de vida de `/solve`
estão em [Resolução](../docs/solving.md).

## Estrutura

```text
src/
├── data/
│   ├── loader.py     CSVs para DataFrames
│   ├── validator.py  checagens estruturais e referenciais (S1–S7)
│   ├── data.py       a instância validada, parâmetros derivados, V1–V5
│   └── constants.py  toda string de domínio; nenhuma fixa em outro lugar
├── model/
│   ├── model.py      o modelo CP-SAT, R1–R7, as quatro etapas
│   ├── checker.py    recalcula R1–R7 sobre uma solução externa
│   ├── evaluator.py  pontua uma solução externa
│   ├── reporter.py   as tabelas de saída
│   └── control.py    pular, interromper e pausar, consultados entre esperas da etapa
├── utils/            exceções, logging, Problem, exportação, parser da CLI
├── api_deps.py       uploads para um Data validado, comum aos endpoints
├── config.py         padrões dos dados e o SolveSettings por etapa
├── edit.py           o contexto do editor de solução e as turmas fixadas
├── solve_process.py  o processo de otimização, que a API pausa com SIGSTOP
└── solve_progress.py lado Redis de uma execução em andamento
data/default/         planilhas do ano corrente, sincronizadas do Drive (scripts/sync_data.py)
data/solutions/       o que a CLI grava
data/tests/           datasets da suíte; ver docs/testing.md
scripts/              sync com o Drive, gerador de datasets de teste
tests/                suíte pytest
```

## Desenvolvimento

```bash
pip install -r requirements-dev.txt     # inclui requirements.txt
uvicorn app:app --reload --port 8000 --root-path /api   # /solve precisa de Redis
python main.py                          # resolve data/default pela CLI
python main.py -i data/tests/invalid_V1 # ...ou outro diretório de CSVs
python main.py -e S V                   # exclui só estas categorias; -e sozinho não exclui nenhuma

pytest                                  # sem Redis e sem resolução longa
ruff check .                            # 100 colunas para código, 80 para comentários (W505)
mypy src app.py main.py
```

`--root-path /api` é o prefixo que o proxy do Vite remove; sem ele o Swagger quebra. Copie
`example.env` para `.env` para sobrescrever `ALLOWED_ORIGINS` ou `REDIS_URL`.

Nomes de coluna dos relatórios são chaves que a UI indexa pela string exata: renomeie os dois
lados no mesmo commit ([Idioma](../docs/language.md)).
