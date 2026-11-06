# O modelo

O código é a autoridade: `api/src/model/model.py` para restrições e objetivos,
`Data._build_params` em `api/src/data/data.py` para os parâmetros derivados. A notação segue a
monografia.

## Regras

R1–R7 são limites rígidos. Uma atribuição que viola algum deles não é solução.

| Regra | Significado |
| ----- | ----------- |
| R1 | Toda turma vai a exatamente um professor |
| R2 | Uma turma só vai a professor com `W_cp > 0`: apto, com preferência ou pré-atribuído |
| R3 | Cada professor cumpre sua carga horária anual mínima |
| R4 | A carga excedente fica dentro do teto do professor |
| R5 | O desbalanceamento entre semestres fica dentro do teto do professor, se ele está ativo nos dois |
| R6 | Teto de turmas PDS1/PDS2 por professor por semestre |
| R7 | Teto de turmas da mesma disciplina por professor por ano; PDS fica de fora, pois R6 já a limita |

R2 vale por construção: o modelo só cria `x_cp` onde `W_cp > 0`.

## A matriz de pesos

`W_cp` é o peso de atribuir a turma `c` ao professor `p`. Vale a primeira regra aplicável:

1. Professor inativo no semestre da turma: 0.
2. Turma pré-atribuída: 10 para esse professor, 0 para os demais.
3. Preferência declarada pela turma: esse valor, no mínimo 2.
4. Preferência por outra turma da mesma disciplina, em qualquer semestre: 2.
5. Senão, aptidão: 1 se apto, 0 se não.

Um peso errado nunca gera erro: o otimizador devolve `OPTIMAL` para o objetivo errado. Por
isso a maioria dos bugs de atribuição está em `Data._build_params`.

## Objetivos

`PDTFModel` resolve em quatro etapas lexicográficas:

| Etapa | Objetivo | pt-BR |
| ----- | -------- | ----- |
| 1 | Maximizar a média de `W_p` (peso médio das turmas de um professor) | satisfação global |
| 2 | Maximizar o menor `W_p` (`W_min`) | equilíbrio da satisfação |
| 3 | Minimizar a média de `N_p` (disciplinas diferentes por professor) | fragmentação global |
| 4 | Minimizar o maior `N_p` (`N_max`) | equilíbrio da fragmentação |

Os objetivos percorrem `P_otm`: os professores com turma garantida (carga mínima positiva ou
pré-atribuição) fora das categorias excluídas. Os objetivos 1 e 3 otimizam somas sobre
`P_otm`, que têm o mesmo ótimo das médias; a divisão só acontece no relatório.

`W_p` é truncado em `1/SCALE` para o CP-SAT tratá-lo como inteiro.

`N_p` soma `y_pd` ("`p` leciona ao menos uma turma não pré-atribuída da disciplina `d`") sobre
as disciplinas exceto PDS1/PDS2. Turmas pré-atribuídas não contam porque são fixas; contá-las
deixaria as pré-atribuições de um único professor definirem `N_max` para todos. `W_min`,
`N_max` e `y_pd` são definições de variável, não regras, e valem em todas as etapas.

## Etapas, orçamentos e fatores de relaxação

Cada etapa otimiza seu objetivo e passa o ótimo como limite para as etapas seguintes,
relaxado pelo seu **fator de relaxação**. A relaxação do objetivo 3 incide sobre a soma, então
conta disciplinas em todo `P_otm`, não por professor.

Cada etapa tem seu orçamento de tempo e repassa o que sobrar às seguintes; uma execução dura no
máximo a soma dos quatro orçamentos, salvo com `no_time_limit`, em que cada etapa roda até
provar a otimalidade. Toda etapa recebe ao menos 1 s, mesmo sem tempo sobrando, então uma
execução que esgota o orçamento cedo pode passar da soma em até 3 s.

Uma etapa depois da primeira que termina sem solução própria (o tempo acabou, ou foi pulada ou
interrompida antes de achar uma) fica como pulada e mantém a melhor solução até agora; a
execução segue para a próxima etapa, ou termina se foi interrompida. Na primeira etapa não há
solução a manter, e a execução falha.

| Etapa | Orçamento padrão | Fator de relaxação | Padrão |
| ----- | ---------------- | ------------------ | ------ |
| 1 | 150 s | fração do ótimo que as etapas seguintes devem manter, em [0, 1] | 1 |
| 2 | 30 s | idem | 1 |
| 3 | 150 s | disciplinas a mais que as etapas seguintes podem somar, inteiro ≥ 0 | 0 |
| 4 | 30 s | sem fator: é a última etapa | — |

`solve()` recebe orçamentos e fatores em um `SolveSettings` (`api/src/config.py`). Flags da CLI
e parâmetros de query de `/solve` são planos (`max_time_obj1`, `relax_obj1`…);
`build_solve_settings` é o único lugar que os converte.
