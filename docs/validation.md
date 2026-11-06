# Validação e erros

As camadas de validação rodam na ordem do pipeline e param na primeira que encontra um
problema. Toda falha chega ao usuário como um `Problem`, que nomeia a regra, a correção e o
lugar nas planilhas.

## Códigos de regra

Família `INPUT`: o dado é do usuário, então cada código aponta uma edição.

| Código | Falha quando |
| ------ | ------------ |
| S1 | número de colunas diferente do esperado |
| S2 | cabeçalho de coluna de aptidão duplicado |
| S3 | célula obrigatória vazia |
| S4 | valor do tipo errado ou fora da faixa que o modelo supõe (disciplina de 0 hora, preferência acima de 10, flag de ativo diferente de 0 ou 1, semestre fora de 1 e 2 em Turmas ou Preferências, teto de horas negativo ou fracionário), ou categoria de professor lida como vazia (`NA`, `NULL`, `None`…) ou com vírgula |
| S5 | duas linhas com a mesma identidade |
| S6 | referência a algo não definido |
| S7 | célula de aptidão fora de `{vazio, 0, 1}` |
| S8 | planilha enviada vazia, fora de UTF-8 ou CSV inválido (num arquivo de solução, a mesma falha é `A1`) |
| S9 | nenhum professor participa dos objetivos: todos sem turma garantida ou de categoria excluída |
| V1–V5 | as checagens lógicas abaixo |

Família `AUDIT`: achados sobre uma solução pronta, que nenhuma edição isolada resolve.

| Código | Falha quando |
| ------ | ------------ |
| A1 | solução ou arquivo `fixed` ilegível, ou com uma linha que não se resolve |
| A2 | turma repetida em uma solução ou arquivo `fixed` |
| A3 | menos de duas ou mais de quatro soluções para comparar |
| PRE | solução contradiz uma pré-atribuição, ou turma pré-atribuída fixada em outro professor |
| FIX | turma fixada no editor faz parte do núcleo de inviabilidade |
| R1–R7 | limites rígidos ([O modelo](model.md#regras)), checados por `SolutionChecker` ou nomeados pelo núcleo de inviabilidade; `R2` também recusa turma fixada em par com `W_cp = 0` |
| GEN | falha sem regra por trás, para quem reporta prosa própria |

## As camadas

### 1. Estrutura: `DataValidator.validate_structure()`

Só a contagem de colunas, antes de o loader renomeá-las, porque toda leitura posterior usa a
posição. O texto do cabeçalho não é checado.

Uploads chegam por `read_sheet_csv` (`api/src/api_deps.py`), que transforma arquivo vazio, fora
de UTF-8 ou ilegível em `S8`. `read_upload` recusa arquivo acima de 10 MB com `413` depois de o
Starlette gravar a parte em disco, antes de carregá-la na memória.

### 2. Células, linhas, referências: `DataValidator.validate()`

Tipos, ids duplicados, colunas de aptidão duplicadas, preferências por disciplina ou turma
inexistente, aptidão fora de `{vazio, 0, 1}`. Os erros são acumulados, então uma execução
reporta todos de uma vez.

### 3. Lógica, V1–V5: `Data._run_logical_validation()`

Roda sobre os parâmetros derivados, depois de `Data` construído, e pega entradas
comprovadamente insolúveis:

| Checagem | Falha quando |
| -------- | ------------ |
| V1 | A soma das cargas mínimas passa do total de horas ofertadas |
| V2 | O total de horas passa da capacidade total (carga mínima mais excedente máximo dos professores ativos em algum semestre) |
| V3 | Alguma turma não tem professor com `W_cp > 0` |
| V4 | A carga anual mínima de um professor passa das horas de todas as turmas que ele pode assumir, ou ele tem carga mínima num semestre em que está inativo |
| V5 | Para um professor ativo nos dois semestres, a carga anual mínima passa de duas vezes as horas que ele pode assumir no semestre mais escasso mais seu desbalanceamento máximo: R5 impede que o outro semestre compense a diferença |

O CP-SAT também rejeitaria essas entradas, mas só com `INFEASIBLE`; V1–V5 nomeiam o professor e
os números em conflito.

V3 tem duas mensagens. Uma turma pré-atribuída a professor inativo naquele semestre também
fica com a coluna de `W_cp` toda zero (regras 1 e 2 dos pesos) e é reportada como problema de
pré-atribuição, não de aptidão.

### 4. Inviabilidade: CP-SAT

Limites R3–R7 válidos um a um que se contradizem; só o otimizador prova isso.

Quando uma etapa termina `INFEASIBLE`, `_diagnose_infeasibility` reconstrói R1/R2 com um
literal de assunção por limite R3–R7 e por turma fixada, e lê o núcleo de inviabilidade. Cada
limite do núcleo vira um problema na linha do professor, com uma correção que nomeia a célula
(ou o padrão em *Limites das restrições*) a relaxar; cada turma fixada vira um `FIX`. O título
depende do desfecho:

* núcleo encontrado: relaxe um dos limites listados ou desafixe uma turma;
* limites válidos sozinhos: culpa dos fatores de relaxação das etapas anteriores;
* nada a culpar (estourou os 10 s ou outro motivo): uma lista do que conferir à mão.

### 5. Soluções prontas: `SolutionChecker`

Recebe uma solução feita fora (em geral a planilha da coordenação, para comparação) e
recalcula R1–R7 em Python puro. Deve concordar com as restrições de `PDTFModel`. Também pega o
que o modelo nunca produz: turma sem professor (R1), par inapto (R2), pré-atribuição quebrada,
linha duplicada, alias desconhecido, e lista todas as violações com o valor ofensor. R6 usa o
teto padrão de PDS e R7 o teto de cada professor, como o modelo.

`SolutionEvaluator` pontua uma solução externa nos quatro objetivos fixando todo `x_cp` e
resolvendo uma vez, para que os números venham das expressões do próprio modelo. Antes, roda o
`SolutionChecker`: um `A1` ou `A2` vira `DataValidationError`, e uma violação R1–R7 ou `PRE`
sem eles, `ModelInfeasibleError`.

## Uma forma para todo problema

Toda falha que o usuário vê é um `Problem` (`api/src/utils/problems.py`):

```python
Problem(
    code=Code.S3,
    problem="A coluna 'Nome' está sem valor.",
    fix="Preencha a célula ou remova a linha.",
    targets=(ErrorTarget(sheet=Sheet.PROFESSORS, line=7),),
)
```

A mensagem é derivada, nunca escrita à mão:

```text
[S3 ] A coluna 'Nome' está sem valor. Em 'Professores', linha 7 do CSV. Preencha a célula ou remova a linha.
```

A localização vem só de `targets`, então mensagem e destino não divergem. Só a família `AUDIT`
pode omitir `fix`; um `Problem` de entrada sem correção lança erro.

Um `ErrorTarget` aponta uma linha (`line`), uma célula (`line` + `column`, só em aptidão) ou a
planilha inteira (nenhum dos dois). A linha conta o CSV como o usuário vê, com cabeçalho:
linha = índice + 2 (`Data.csv_line`). Alvos de aptidão também levam os aliases de professor e
disciplina, porque a grade da UI segue as listas de Professores e Disciplinas, não a ordem do
CSV.

A UI transforma cada alvo em um botão que abre a aba e vai à linha, célula ou planilha
(`ui/src/utils/errorLocation.ts`, exibido por `ui/src/components/ProblemList.tsx`). Dois alvos
geram dois botões: V3 de pré-atribuição aponta a turma e a flag de ativo do professor; R2
aponta a turma e a célula de aptidão.

## Erros por HTTP

Toda exceção herda `PDTFModelError`, tem uma tag e pode levar problemas. Cada uma tem
`message`, em inglês, para `str()`, logs e CLI, e `user_message`, em pt-BR, o único texto que
chega ao cliente. `app.py` as converte em
`{"detail": {"message": <user_message>, "errors": [<problem>, ...]}}`, cada problema com sua
mensagem derivada. Com `errors` vazio, a UI mostra só `message`.

| Exceção | Tag | Status |
| ------- | --- | ------ |
| `DataValidationError` | `[DATA ERROR]` | 422 |
| `ModelInfeasibleError` | `[MODEL INFEASIBLE]` | 422 |
| `ModelStateError` | `[MODEL ERROR]` | 409 |
| `SolverTimeLimitError` | `[SOLVER ERROR]` | só ocorre dentro de uma execução |
| qualquer outra | | 500 |

Uma execução roda em segundo plano, então sua falha não passa por handler: `run_solver_job`
grava o `user_message` e os problemas no registro Redis da execução.

Algumas recusas acontecem antes de qualquer exceção nossa. O 422 de parâmetros tem o mesmo
corpo, com `errors` vazio; as demais respondem `{"detail": "<texto em pt-BR>"}`:

| Status | Quando |
| ------ | ------ |
| 400 | `/compare` recebe menos de dois arquivos, mais de quatro, ou dois cujos nomes diferem só na extensão; formulário multipart ilegível, com arquivos ou campos demais ou campo grande demais |
| 404 | caminho inexistente, ou `job_id` desconhecido ou malformado |
| 405 | método não aceito pelo caminho |
| 413 | upload acima de 10 MB; o nginx limita a requisição inteira ao mesmo valor |
| 422 | parâmetro de query fora da faixa (orçamento 0 ou acima de 86 400 s, fator de relaxação acima de 1, `inf`); a resposta nomeia cada campo pelo rótulo da UI; arquivo ausente no upload |
| 429 | fila de execuções cheia |
| 503 | `/health` não alcança o Redis |
