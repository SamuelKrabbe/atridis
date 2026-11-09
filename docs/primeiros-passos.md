# Primeiros passos

Este guia é para quem vai desenvolver o Atridis pela primeira vez. Ele cobre a primeira semana:
rodar o sistema, entender as pastas e saber por onde começar cada tarefa. Os detalhes estão nos
outros documentos, linkados ao fim.

## O que o sistema faz

O Atridis distribui as turmas de um ano entre os professores da FACOM/UFMS. A coordenação
carrega cinco planilhas: professores, disciplinas, turmas, preferências e elegibilidade. Um
modelo de otimização (CP-SAT, do Google OR-Tools) respeita as regras da instituição e os limites
de carga de cada professor, e escolhe a atribuição que maximiza a satisfação e mantém baixo o
número de disciplinas diferentes por professor. O resultado pode ser exportado, comparado com
outras soluções ou editado à mão na tela.

## Como rodar

### Tudo em contêineres

O jeito mais simples. Precisa de Docker ou Podman; se faltar, o script oferece instalar.

```bash
./run.sh              # constrói e sobe redis, api e ui; abra http://localhost:8000
./run.sh dev up       # igual, mas com hot reload dos fontes, em http://localhost:8080
./run.sh down         # para tudo
./run.sh help         # todos os comandos
```

No modo `dev`, o que você salva em `api/` ou `ui/` recarrega sozinho dentro do contêiner.

### API e UI separadas

Use este modo para depurar com ferramentas da sua máquina. São três terminais.

Primeiro, um Redis local. O endpoint `/solve` precisa dele; os testes, não.

```bash
docker run --rm -p 6379:6379 docker.io/library/redis:7.4-alpine
```

Segundo, a API. Precisa de Python 3.14.

```bash
cd api
python -m venv venv && source venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app:app --reload --port 8000 --root-path /api
```

`--root-path /api` é obrigatório: é o prefixo que o proxy da UI remove. Sem ele, o Swagger em
`http://localhost:8000/docs` quebra.

Terceiro, a UI. Precisa de Node 22.

```bash
cd ui
npm install
npm run dev           # http://localhost:8080; /api/* vai por proxy para :8000
```

A porta 8080 é fixa. Se estiver ocupada, o Vite não sobe.

A API também roda sem servidor, pelo terminal:

```bash
cd api
python main.py                           # resolve data/default e grava em data/solutions
python main.py -i data/tests/invalid_V1  # outro diretório de CSVs
python main.py --help                    # todas as flags
```

## Mapa das pastas

```text
api/app.py                  os endpoints HTTP
api/main.py                 a mesma otimização, pelo terminal
api/src/data/               leitura e validação das planilhas; data.py calcula os parâmetros
api/src/model/              o modelo CP-SAT (model.py), o checker, o evaluator e o reporter
api/src/utils/              exceções, Problem, logger, exportação
api/src/edit.py             o que o editor de solução pede à API
api/src/solve_process.py    o processo que roda a otimização; solve_progress.py grava no Redis
api/data/default/           as planilhas reais do ano, anonimizadas
api/data/tests/             um diretório por caso de teste de dataset
api/tests/                  a suíte pytest
ui/src/App.tsx              a página única; a lista de abas está aqui
ui/src/pages/               uma tela por aba
ui/src/components/          widgets; results/ tabelas e gráficos, edit/ o editor de solução
ui/src/api/client.ts        toda chamada à API
ui/src/utils/edit/          as fórmulas que o editor recalcula no navegador
ui/src/DataContext.tsx      as planilhas carregadas e as configurações, compartilhadas entre abas
docs/                       como o sistema funciona
run.sh                      sobe e para os contêineres
```

## O caminho de uma execução

Quando o usuário clica em "Executar otimizador", os dados passam por esta sequência:

1. **`DataLoader`** (`api/src/data/loader.py`) transforma os cinco CSVs em DataFrames. Antes,
   `DataValidator` confere a estrutura: número de colunas, células vazias, tipos, referências
   entre planilhas (códigos S1–S7).
2. **`Data`** (`api/src/data/data.py`) troca os nomes por ids numéricos e calcula os parâmetros
   do modelo. O principal é `W_cp`, o peso de dar a turma `c` ao professor `p`; ele junta
   pré-atribuição, preferência e elegibilidade. Depois roda as checagens lógicas V1–V5, que
   pegam dados sem solução possível antes de chamar o otimizador.
3. **`PDTFModel`** (`api/src/model/model.py`) monta o modelo CP-SAT com as regras R1–R7 e
   resolve em quatro etapas, uma por objetivo: satisfação global, equilíbrio da satisfação,
   fragmentação global e equilíbrio da fragmentação. Cada etapa tem seu orçamento de tempo e
   passa a sobra adiante; seu resultado, ajustado pelo fator de relaxação, restringe as
   seguintes.
4. No fim, três leitores da solução:
   * **`SolutionReporter`** (`reporter.py`) gera as tabelas que a tela mostra;
   * **`SolutionChecker`** (`checker.py`) confere R1–R7 em uma solução vinda de fora;
   * **`SolutionEvaluator`** (`evaluator.py`) pontua uma solução vinda de fora nos quatro
     objetivos, para as abas de avaliação e de comparação.

Na API, `/solve` responde na hora com um `job_id` e roda a otimização em outro processo. A UI
consulta `/solve/status/{job_id}` a cada segundo. O Redis guarda o estado da execução.

Toda falha vira um `Problem` (`api/src/utils/problems.py`): código da regra, texto do problema,
correção sugerida e a planilha e linha onde está. A UI transforma isso em um botão que leva o
usuário à célula.

## Por onde começar cada tarefa

**Adicionar uma validação dos dados.** As checagens lógicas estão em
`Data._run_logical_validation` (`api/src/data/data.py`); as estruturais, em
`DataValidator.validate` (`api/src/data/validator.py`). Crie o código em `Code`
(`api/src/utils/problems.py`) e escreva o texto em pt-BR, com uma correção. Crie um diretório
`api/data/tests/invalid_<código>_<detalhe>/` com cinco CSVs que falhem só nessa checagem: o
teste `tests/test_datasets.py` o encontra sozinho pelo nome. Documente o código em
[Validação e erros](validation.md).

**Mudar uma restrição ou um objetivo.** O modelo está em `PDTFModel.build`
(`api/src/model/model.py`). A mesma regra existe em mais dois lugares, que precisam mudar
juntos: `SolutionChecker` (`api/src/model/checker.py`), que confere soluções externas, e
`ui/src/utils/edit/stats.ts`, que o editor usa no navegador. O teste
`api/tests/test_edit_formulas.py` falha se os três divergirem; atualize a referência dele
também. Leia [O modelo](model.md) antes.

**Mudar uma tela.** Cada aba é um arquivo em `ui/src/pages/`; a lista de abas está em
`ui/src/App.tsx`. O estado compartilhado (planilhas, configurações) está em
`ui/src/DataContext.tsx`. Chamadas à API ficam só em `ui/src/api/client.ts`. Os nomes de coluna
das tabelas de resultado vêm da API e a UI os busca pela string exata: se renomear um lado,
renomeie o outro no mesmo commit.

**Adicionar um teste.** Na API, os testes ficam em `api/tests/`, um arquivo por assunto; as
instâncias pequenas vêm das fábricas de `api/tests/builders.py`. Todo arquivo novo precisa ser
citado em [Testes](testing.md), senão `test_docs_index.py` falha. Na UI, crie um `*.test.ts` ao
lado do arquivo testado em `ui/src/utils/`; o Vitest roda em Node, sem navegador, então teste
funções puras.

## Testes, lint e tipos

Rode antes de considerar uma mudança pronta. São os mesmos comandos do CI.

```bash
cd api && ruff check . && mypy src app.py main.py && pytest
cd ui  && npm run lint && npm test && npm run build
```

`pytest` não precisa de Redis e não roda otimizações longas.

## Idioma

Tudo que o usuário lê é em português do Brasil: texto de tela, mensagens de erro, nomes de
coluna, comentários, docstrings e esta documentação. Tudo que o código usa fica em inglês:
nomes de variáveis, funções e arquivos, linhas de log, chaves de payload da API e mensagens de
commit. Um conceito tem um só nome; o glossário em [Idioma](language.md) diz qual. Não escreva
"aborto" nem "abortar": o termo é "interromper".

Comentários dizem só o que o código não diz: uma restrição, uma armadilha, uma invariante.
Nunca descrevem a linha de baixo nem a história da mudança. Sem `TODO` e sem código comentado.

## Para ir mais fundo

| Documento | Quando ler |
| --------- | ---------- |
| [O modelo](model.md) | antes de mexer em regra, peso ou objetivo |
| [Validação e erros](validation.md) | antes de criar ou mudar uma mensagem de erro |
| [Resolução](solving.md) | antes de mexer em `/solve`, fila, pausa ou editor de solução |
| [Testes](testing.md) | para achar o teste de cada coisa e adicionar um dataset |
| [Desenvolvimento](development.md) | contêineres, portas e regras de comentário |
| [Idioma](language.md) | glossário e o que fica em cada língua |
| [api/README.md](../api/README.md) e [ui/README.md](../ui/README.md) | a estrutura de cada lado |
