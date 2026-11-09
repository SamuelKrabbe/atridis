# Testes

```bash
cd api && pytest      # sem Redis e sem resolução longa
cd ui  && npm test    # Vitest, em Node, sem navegador
```

A suíte da API tem datasets, que rodam o pipeline inteiro sobre CSVs reais, e testes unitários
sobre instâncias pequenas em memória.

## Datasets

`tests/test_datasets.py` roda cada diretório de `api/data/tests/` (cinco CSVs). O nome,
`<tipo>_<código>[_detalhe]`, declara o resultado esperado, então **adicionar um diretório
adiciona um caso de teste**:

| Prefixo | Deve |
| ------- | ---- |
| `invalid_V*` | falhar na validação lógica com esse código e nenhum outro |
| `malformed_S*` | falhar na validação estrutural ou referencial com esse código e nenhum outro |
| `infeasible_R*` | passar em V1–V5 e então fazer `solve()` lançar nomeando essa regra |
| qualquer outro | carregar e construir sem erro |

`api/data/default` também precisa carregar e construir. Os datasets `infeasible_*` e os
`malformed_*` de S1, S3, S4 e S5 são `data/default` com uma alteração cada, gerados por
`python -m scripts.build_test_datasets` (em `api/`). Rode-o de novo após importar dados novos;
ele para se a importação mudou algum valor que uma alteração substitui. Os `invalid_*` e
`malformed_S6_preference_unknown_class` são escritos à mão. S2, S7, S8 e S9 não têm dataset;
testes unitários os cobrem.

## Testes unitários

As instâncias vêm das fábricas de `tests/builders.py`, importadas explicitamente;
`tests/conftest.py` só zera, antes de cada teste, as vagas do otimizador e das avaliações, a
admissão e a varredura de `app.py`. Os nomes dos testes descrevem os casos.

### O modelo

* `tests/test_weight_matrix.py` — um teste por regra de `W_cp`
  ([O modelo](model.md#a-matriz-de-pesos)).
* `tests/test_solution_checker.py` — um teste por regra, cada um violando só ela, mais uma
  solução válida sem nenhum achado. Junto de `test_datasets.py`, confere o modelo contra o
  checker em R3–R7.
* `tests/test_discipline_count.py` — `N_p` exclui turmas pré-atribuídas e PDS; a tabela por
  professor as mostra em `pre_p` e `PDS_p`.
* `tests/test_objective_guards.py` — sem professor algum em `P_otm`, a construção para com S9.
* `tests/test_infeasibility_messages.py` — o que uma etapa `INFEASIBLE` diz: os limites do
  núcleo, cada um com sua correção, e outro título quando não há núcleo.
* `tests/test_fixed_classes.py` — turmas fixadas: respeitadas sem virar pré-atribuição,
  recusadas por linha antes da fila, conjunto vazio igual ao modelo de sempre, e as que os
  limites não comportam nomeadas pelo núcleo na linha que o editor reconhece.
* `tests/test_edit_formulas.py` — o alarme das fórmulas que o editor repete em TypeScript
  (`ui/src/utils/edit/`). Uma referência em Python calcula cargas, `W_p`, `N + PRE + PDS`,
  R3–R7 e objetivos só a partir de `edit_context()` e deve bater com Reporter, Checker e
  Evaluator. Quando falhar, atualize o editor e a referência juntos.

### Entrada e validação

* `tests/test_preference_integrity.py` — preferência por turma não ofertada é recusada.
* `tests/test_unassignable_classes.py` — V3, com a mensagem própria para turma pré-atribuída a
  professor inativo.
* `tests/test_alias_uniqueness.py` — um alias de disciplina duplicado também duplica uma
  coluna de aptidão; o erro aponta a linha de Disciplinas.
* `tests/test_numeric_aliases.py` — alias numérico de professor com célula vazia na mesma
  coluna não vira "123.0".
* `tests/test_value_ranges.py` — as faixas numéricas que o modelo supõe, recusadas na célula
  como S4 ou V4.
* `tests/test_professor_categories.py` — categoria de professor e categorias excluídas: sem
  espaços nas pontas, sem diferenciar maiúsculas; valor lido como vazio ou com vírgula é
  recusado.
* `tests/test_csv_uploads.py` — `read_sheet_csv` e `read_solution_csv`: `S8` com a aba de
  destino, `A1` nomeando o arquivo, o limite de 10 MB antes da leitura, nenhuma mensagem do
  pandas vazando.
* `tests/test_error_reporting.py` — quais códigos exigem correção, como os alvos viram a frase
  de localização e se as falhas estruturais apontam a linha, planilha ou célula certa.

### Resolução e API

* `tests/test_solver_control.py` — pular e interromper em `PDTFModel` com controles roteirizados, e
  um controle que lança (Redis fora) encerrando a busca.
* `tests/test_solve_queue.py` — as vagas do otimizador: execução na fila interrompida ou sem
  acompanhamento cede o lugar, o contador do `429` sobrevive a falha do Redis, a varredura de
  inicialização falha o que um processo encerrado deixou, e a consulta só renova o prazo de
  execução viva.
* `tests/test_pause_resume.py` — a pausa entrega uma atribuição completa e não gasta
  orçamento, a etapa para no próprio prazo sem `max_time_in_seconds`, e, num processo de
  verdade, pausar, continuar, interromper ou perder o acompanhamento durante a pausa, a vaga
  devolvida e retomada, o pulo pedido na pausa que só chega ao processo ao continuar, e o
  processo encerrado sem resultado.
* `tests/test_solve_process.py` — `PipeSolveControl`: ordem dos eventos, `ABORT` que persiste,
  comando durante a pausa, comando desconhecido e limpeza quando `pidfd_open` falha.
* `tests/test_api_http.py` — a API pelo ASGI: exceção para status, `job_id` malformado ou
  desconhecido, `/watch` só para execução viva, 404/405/400 em pt-BR, 422 com os rótulos da
  UI, a varredura de inicialização que tenta de novo e a URL do Redis sem senha no log.
* `tests/test_stage_handoff.py` — o orçamento de cada etapa e a sobra repassada, as folgas das
  etapas 1–3 e a etapa sem solução que mantém a anterior.
* `tests/test_evaluation_errors.py` — linha ilegível ou repetida na solução avaliada é erro do
  arquivo (`422` de dados), não restrição violada.
* `tests/test_solve_progress.py` — o que `RedisSolveControl` publica e como consome um
  comando, contra um stub em dict.
* `tests/test_solve_job_failures.py` — uma falha de domínio numa execução chega como `FAILED`
  com seus problemas, não como erro interno.
* `tests/test_stage_reporting.py` — o limite e os dois gaps de cada etapa, inclusive limite
  zero ou negativo.
* `tests/test_professor_report.py` — células em branco da tabela por professor (um zero
  pareceria resultado), as categorias, e a tabela global começando pelos quatro limites
  padrão.
* `tests/test_comparison.py` — `/compare` com um arquivo ruim entre os bons: a linha dele diz o
  motivo, branco vira `null`, nomes que diferem só na extensão são recusados, e um bug do
  Evaluator não aparece como `FAILED`.
* `tests/test_edit_context.py` — o que `/edit/context` entrega: limites, pesos e participação
  nos objetivos iguais aos do modelo, e o turno lido por posição.
* `tests/test_cli_parser.py` — `-i` e `-e` de `main.py`; diretório de entrada ausente é erro de
  uso.

### Guardas contra divergência

* `tests/test_ui_defaults.py` — `ui/src/defaults.json` deve igualar `SolverDefaults`.
* `tests/test_editor_report_columns.py` — todo cabeçalho e nome de linha que a checagem de
  consistência do editor lê (`ui/src/utils/edit/reportColumns.json`) deve existir nas tabelas
  do Reporter.
* `tests/test_docs_index.py` — esta página deve citar todo módulo de `api/tests/`, e nenhum que
  não exista mais.

## UI

O Vitest roda todo `*.test.ts` de `ui/src`, em Node sem DOM:

* `utils/edit/stats.test.ts` — os quatro objetivos arredondados como os relatórios mostram,
  cada regra violada contada uma vez, e `allStats` reaproveitando o objeto do professor que a
  mudança não tocou;
* `utils/edit/candidates.test.ts` — quem pode assumir uma turma (ninguém, se pré-atribuída),
  a ordem por peso e por aumento de `N_p`, e as turmas que um professor pode receber;
* `utils/edit/consistency.test.ts` — a checagem ao abrir o editor: nenhum achado quando os
  números batem, e o professor e a coluna nomeados quando divergem;
* `utils/edit/history.test.ts` — desfazer e refazer; desfazer um movimento nunca solta uma
  turma fixada antes;
* `utils/edit/draft.test.ts` — rascunho que não cabe mais na instância é descartado e
  reportado, rascunho antigo ainda carrega, o resumo é lido sem o rascunho;
* `utils/edit/pins.test.ts` — um problema `FIX` encontra sua turma pela linha;
* `utils/edit/solution.test.ts` — o CSV de solução que o editor escreve é lido de volta; turma
  repetida, sem professor ou com professor desconhecido é recusada;
* `utils/solveJob.test.ts` — qual comando está pendente, o que uma execução `FAILED` reporta e a
  contagem regressiva da pausa;
* `utils/apiError.test.ts` — toda resposta não-OK vira texto em pt-BR sem nome de parâmetro
  nem de campo do Pydantic;
* `utils/eligibility.test.ts` — o CSV de aptidão escrito e lido de volta, com aspas e zeros à
  esquerda preservados;
* `utils/importFiles.test.ts` — "Importar tudo" reconhece a planilha pelo nome do arquivo e
  recusa nome ambíguo;
* `utils/chartExport.test.ts`, `utils/csv.test.ts`, `utils/dataReadiness.test.ts`,
  `utils/evaluation.test.ts`, `utils/exportAll.test.ts`, `utils/histograms.test.ts`,
  `utils/numberFormat.test.ts`.
