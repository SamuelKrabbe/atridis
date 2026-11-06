# Idioma

Tudo que o usuário lê é pt-BR, assim como comentários, docstrings e documentação. O que o
código usa para rotear fica em inglês.

| pt-BR | Inglês |
| ----- | ------ |
| texto de tela, botões, cabeçalhos de tabela, rótulos de gráfico | identificadores, linhas de log, `--help` da CLI |
| comentários, docstrings, `README`s e `docs/` | palavras-chave das docstrings Google (`Args:`, `Returns:`, `Raises:`, `Attributes:`), mensagens de commit |
| mensagens de validação e do otimizador (`user_message`, prosa de `Problem`) | `message` das exceções |
| nomes de coluna dos relatórios, cabeçalhos de todo CSV ou JSON exportado | chaves de payload da API e parâmetros de query |
| rótulos de status (`ótima`, `inviável`…) | todo valor de enum em que o código roteia |

Ficam em inglês, entre outros, `Code` (`S1`–`S9`, `V1`–`V5`, `R1`–`R7`, `A1`–`A3`, `PRE`,
`FIX`, `GEN`), `Sheet` (seus valores são ids de aba da UI), os campos de `ErrorTarget` e os
status do CP-SAT `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN`, `MODEL_INVALID`;
`utils/statusLabels.ts` traduz os status para exibição.

Não há biblioteca de i18n: escreva o texto em português direto no arquivo que o usa. Português
é 20–30% mais longo que inglês, então confira o layout em 1366px.

## Nomes de coluna dos relatórios são chaves

`SolutionReporter` (`api/src/model/reporter.py`) gera os nomes de coluna, a UI os indexa pela
string exata (`ui/src/components/results/columnLayouts.ts`, `utils/histograms.ts`,
`pages/ComparisonPage.tsx`) e eles viram os cabeçalhos do arquivo exportado. Se uma chave não
bate, `resolveColumns` cai em silêncio numa tabela plana, sem agrupamento.

Renomeie nos dois lados no mesmo commit. Vale também para os nomes de métrica da tabela
global, que `ObjectiveLadder.tsx` remonta por template (`Limite obj 1 (Satisfação global)`), e
para os prefixos da comparação por solução (`Peso [nome]`), que `histograms.ts` separa.

## Glossário

Um conceito, um termo. A monografia é a autoridade; procure nela antes de inventar um termo.

| Conceito | pt-BR | Nota |
| ---- | ---- | ---- |
| teaching load, per semester | carga horária atribuída por semestre | o relatório mostra `(STL_p1)`, `(STL_p2)` |
| minimum teaching load | carga horária mínima | o título do grupo mostra `(STL_min)` |
| annual average load | carga horária atribuída — média | valor anual dividido por 2 |
| teaching overload | carga horária excedente | o relatório mostra `(TO_p)`, limite `(TO_max)` |
| imbalance | desbalanceamento | o relatório mostra `(Δ_p)`, limite `(Δ_max)`; `Δ` é U+0394 |
| distinct disciplines | disciplinas diferentes | o relatório mostra `(N_p)`; sem turmas pré-atribuídas e PDS |
| preassigned disciplines | disciplinas pré-atribuídas | o relatório mostra `(pre_p)`: as não-PDS alcançadas só por pré-atribuição |
| teaches PDS | leciona PDS | o relatório mostra `(PDS_p)`, 1 ou 0; `N + PRE + PDS`, como a UI exibe, conta cada disciplina uma vez |
| assignment weight, per class | peso da atribuição | `(W_cp)` |
| average assignment weight | peso anual médio | o relatório mostra `(W_p)` |
| class | turma | |
| held / assigned class | turma atribuída | nunca "detida" |
| preassignment | pré-atribuição | a célula `Professor pré-atribuído` da turma |
| pin, pinned class | fixar, turma fixada | não é pré-atribuição ([Resolução](solving.md#turmas-fixadas)) |
| objective 1 | satisfação global | rótulo de etapa, `model.py` |
| objective 2 | equilíbrio da satisfação | |
| objective 3 | fragmentação global | |
| objective 4 | equilíbrio da fragmentação | |
| solver | otimizador | |
| solver slot | vaga do otimizador | uma de duas execuções simultâneas |
| stage | etapa | |
| run / job | execução | `job_id` e as chaves `job:*` continuam em inglês |
| queue | fila | |
| abort | interromper, interrupção | |
| pause / resume | pausar / continuar | nunca "retomar" em texto de usuário |
| watch lease | prazo de acompanhamento | `job:{id}:watch` |
| incumbent / best so far | melhor solução até agora | |
| bound | limite | |
| gap | gap | fica em inglês, como na monografia |
| relaxation factor | fator de relaxação | nunca "relaxamento" nem "afrouxar" |
| slack | folga | o quanto uma etapa pode ceder: `1 - fator` nas etapas 1 e 2, disciplinas a mais na 3 |
| sheet | planilha | |
| tab | aba | |
| record / row | registro | |
| bulk import | Importar tudo | o botão do cabeçalho e seu diálogo |
| solver status | ótima, viável, inviável, avaliada, interrompida, pausada, pulada, pendente, em execução | só exibição; os valores continuam em inglês |

Um símbolo do modelo exibido em um rótulo fica exatamente como está, nunca traduzido nem
renomeado (`TO_p` não vira `CHE_p`). Rótulos sem símbolo não ganham um.
