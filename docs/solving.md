# Resolução

`/solve` valida as planilhas, coloca a execução na fila e responde `202` com um `job_id`; o
cliente consulta o resultado, pois a execução dura até esgotar seu orçamento.

## Endpoints

| Endpoint | Faz |
| -------- | --- |
| `POST /solve` | Enfileira uma execução; `202` com `job_id`. Um arquivo `fixed` opcional fixa turmas ([Edição de solução](#edição-de-solução)) |
| `GET /solve/status/{job_id}` | Status, progresso ao vivo e, quando `COMPLETED`, o resultado |
| `POST /solve/{job_id}/skip` | Pula a etapa em andamento, mantendo sua melhor solução até agora |
| `POST /solve/{job_id}/abort` | Interrompe a execução, mantendo a melhor solução até agora |
| `POST /solve/{job_id}/pause` | Pausa a busca; o status passa a `PAUSED` com a melhor solução até agora |
| `POST /solve/{job_id}/resume` | Continua uma execução pausada de onde ela parou |
| `POST /solve/{job_id}/watch` | Renova o prazo de acompanhamento |
| `POST /evaluate` | Pontua uma solução enviada |
| `POST /compare` | Compara de duas a quatro soluções enviadas |
| `POST /edit/context` | O que o editor de solução precisa das planilhas enviadas |
| `GET /health` | `200` se a API alcança o Redis, `503` se não |
| `GET /docs` | Documentação interativa (Swagger) dos endpoints |

Um `job_id` fora do formato que `/solve` gera (um UUID canônico) responde `404`, como uma
execução inexistente.

`/evaluate`, `/compare` e `/edit/context` respondem na própria requisição, fora do event loop e
sem passar pela fila. `/evaluate` e `/compare` também usam o CP-SAT, então só dois rodam ao mesmo
tempo; os demais esperam. `/compare` serializa suas tabelas por `json_records` porque NaN não é
JSON.

## Ciclo de vida de uma execução

A execução espera a vaga numa thread fora do event loop e, com ela, resolve num processo
próprio (`api/src/solve_process.py`), que a API pode parar com `SIGSTOP`. Só a API grava no
Redis: o processo envia cada evento do `SolveControl` por um pipe, e a API os repete num
`RedisSolveControl`. Há duas vagas do otimizador, pois o CP-SAT usa todos os núcleos durante
todo o orçamento, e uma fila de quatro (`JobAdmission`); com a fila cheia, `/solve` responde
`429`.

O Redis guarda cinco chaves por execução:

| Chave | Guarda | TTL |
| ----- | ------ | --- |
| `job:{id}` | status (`PENDING`, `RUNNING`, `PAUSED`, `COMPLETED`, `FAILED`) e resultado | 1 h |
| `job:{id}:progress` | progresso ao vivo, separado para não disputar a escrita com `COMPLETED` | 1 h |
| `job:{id}:control` | o `SKIP` ou `ABORT` pendente | 1 h |
| `job:{id}:pause` | existe enquanto o cliente quer a execução pausada | 1 h |
| `job:{id}:watch` | o prazo de acompanhamento | 3 min |

A UI consulta o status uma vez por segundo. `progress` é `null` até a execução começar a
publicar, o que distingue uma execução na fila de uma em andamento.

### Prazo de acompanhamento

A execução só continua enquanto algum cliente renova o prazo. Consultar o status renova, assim
como `POST /solve/{job_id}/watch`, que a UI chama a cada 30 s para que trocar de página não
encerre a execução. Os dois só renovam uma execução `PENDING`, `RUNNING` ou `PAUSED`, pois
renovar após o fim recriaria a chave que a execução já apagou; `/watch` numa execução terminada
responde `409`. Quando o prazo vence, a execução se interrompe e libera a vaga, mesmo se ainda
estiver na fila. Sem isso, duas execuções abandonadas sem limite de tempo ocupariam as vagas até
provar otimalidade.

### Pular e interromper

Os dois são cooperativos. `PDTFModel` roda cada etapa em uma thread e consulta o
`SolveControl` enquanto espera, então o comando age no meio da busca. Pular vale só para a etapa
em que chegou; interromper vale pelo resto da execução, inclusive na fila. Os dois mantêm a
melhor solução até agora; se ainda não há solução, a execução falha. Uma etapa depois da
primeira que termina sem solução própria fica como pulada e mantém a da etapa anterior.

`SolveControl` (`api/src/model/control.py`) é um `Protocol`, para manter o Redis fora do
modelo. No processo de otimização ele é um `PipeSolveControl`, que recebe pelo pipe os comandos
que a API lê do Redis; a CLI usa `NullControl`, que nunca comanda. Os testes passam controles
roteirizados para fazer um skip cair no momento escolhido.

### Pausar e continuar

Só uma execução que já começou a busca pausa; na fila, `/pause` responde `409`. A pausa age
na próxima consulta de comandos: o modelo entrega a melhor solução até agora e a API para o
processo com `SIGSTOP`, o que preserva a solução, o limite provado e o que o CP-SAT aprendeu.
Nenhuma solução nova entra entre a entrega e a parada, então a solução exibida é a da busca
parada. O registro `PAUSED` traz em `data` os relatórios dessa solução, no formato de uma
execução `COMPLETED` com `status` `PAUSED`; `data` é `null` se a etapa 1 ainda não achou
solução. A solução final pode ser melhor que a exibida, se a busca continuar.

O tempo em pausa não conta em nenhum orçamento nem relatório. Por isso as etapas não usam o
`max_time_in_seconds` do CP-SAT, cujo relógio correria durante a pausa: `PDTFModel` mede o
tempo ativo e chama `stop_search()` ao fim do orçamento da etapa.

`pause` traz o estado da pausa:

| Campo | Significado |
| ----- | ----------- |
| `slot_released` | a execução ficou pausada mais de 3 min e devolveu a vaga |
| `waiting_slot` | o cliente pediu para continuar e a execução espera uma vaga livre |
| `seconds_left` | segundos até o limite de 30 min encerrar a execução, no momento da consulta |

O registro no Redis guarda `ends_at`, em relógio de parede; `/solve/status` o troca por
`seconds_left`, e a UI faz a contagem regressiva a partir dele. Enquanto há uma execução em
andamento, em qualquer aba da página ou no diálogo de reotimização, a UI pede confirmação antes
de fechar ou recarregar a aba do navegador.

Pular uma execução pausada vale para a etapa em que ela continuar: o processo parado não lê o
pipe, então a API guarda o pedido e o envia depois do `SIGCONT`. Interromper uma execução
pausada, inclusive pelo prazo de acompanhamento vencido, a continua sem precisar de vaga, e ela
termina `COMPLETED` com status `ABORTED` e a melhor solução. O limite de 30 min em pausa tem o
mesmo efeito. Se a execução espera vaga para continuar, a contagem recomeça no pedido. A
admissão segue presa durante a pausa, então nunca há mais que seis processos de otimização
(duas vagas e quatro na fila).

### Reinicializações

Os registros sobrevivem ao processo que os criou. Na inicialização, `fail_stale_jobs` marca
como `FAILED` todo registro `PENDING`, `RUNNING` ou `PAUSED`, para que o cliente de uma
execução interrompida com o processo receba resposta. Se o Redis está fora na subida, a
varredura se repete a cada 10 s até ele voltar, e `/solve` a faz antes de gravar sua execução,
para que ela nunca marque uma execução do próprio processo. No Linux, o kernel encerra o
processo de otimização junto com a API (`PR_SET_PDEATHSIG`), mesmo parado por `SIGSTOP`. O
sinal dispara quando sai a thread que criou o processo, então `SolveProcess` é criado na thread
que o acompanha até o fim. Isso supõe um único processo da API (um segundo processo falharia as
execuções vivas do primeiro), garantido por `--workers 1` em `api/Dockerfile`.

## Edição de solução

O editor move turmas entre professores e reotimiza em torno das turmas fixadas. O lado da UI
está em [ui/README.md](../ui/README.md#editor-de-solução).

### O que o editor lê

`POST /edit/context` (`api/src/edit.py`) entrega o necessário para recalcular R3–R7 e os
quatro objetivos no navegador:

* os limites de cada professor e se ele está em `P_otm` (`in_objectives`);
* de cada turma: turno, flag PDS, pré-atribuição, `line` no CSV de Turmas e os `W_cp`
  positivos (`weights`; par ausente tem peso 0);
* `scale`, o fator em que `W_p` é truncado.

### Turmas fixadas

"Reotimizar o resto" envia as turmas fixadas em `fixed`, um arquivo multipart ao lado das
cinco planilhas, no layout do CSV de solução e lido por posição. Fixar força `x_cp = 1` e nada
mais. Não é pré-atribuição: `W_cp`, `y_pd`, `N_p` e `P_otm` ficam como estariam sem ela, a
turma fixada conta em `N_p`, e fixar uma turma em professor sem carga mínima não o coloca nos
objetivos. Sem `fixed`, o modelo é o de sempre. A CLI não aceita turmas fixadas.

Uma turma fixada inválida por si só é recusada com `422` antes de entrar na fila. Todas as
linhas ruins são reportadas juntas, com a linha do arquivo `fixed` mas sem alvo, pois o
arquivo não é uma planilha:

| Código | Quando |
| ------ | ------ |
| `A1` | arquivo ilegível ou sem linhas, mais linhas que turmas, célula vazia ou não inteira, disciplina, professor ou turma inexistente |
| `A2` | turma fixada duas vezes |
| `PRE` | turma pré-atribuída fixada em outro professor |
| `R2` | par com `W_cp = 0`; o motivo nomeia o semestre inativo ou a falta de aptidão |

Turmas fixadas válidas uma a uma, mas que juntas contradizem os limites, fazem a execução
terminar `FAILED`: o núcleo de inviabilidade nomeia cada uma como problema `FIX` (alvo na
turma e no professor), ao lado dos limites R3–R7 com que colidem. O editor acha a turma pela
`line` que `/edit/context` entregou.
