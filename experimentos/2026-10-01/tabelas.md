# Tabelas dos experimentos (gerado por scripts/analyze.py)

## 5.1 Instância

| Item | Valor |
|---|---|
| Professores | 71 (E: 4, Q: 61, S: 4, V: 2) |
| Professores fora dos objetivos (S, V, E) | 10 |
| Ativos no semestre 1 / 2 | 57 / 57 |
| Disciplinas cadastradas / ofertadas | 132 / 90 |
| Turmas (semestre 1 / 2) | 239 (120 / 119) |
| Soma da CH das turmas, semestre 1 / 2 | 450 / 463 |
| Turmas pré-atribuídas | 106 |
| Preferências declaradas | 994 (de 52 professores) |
| Pares professor–disciplina elegíveis | 413 (61 professores × 68 disciplinas) |

## Todas as execuções (valores finais)

| Execução | Orçamento [s] | Status | Obj 1 (máx) | Obj 2 (máx) | Obj 3 (mín) | Obj 4 (mín) | Gap obj 1 | Tempo [s] |
|---|---|---|---|---|---|---|---|---|
| A1 | 50/10/50/10 | feasible | 457,36 | 5,33 | 134 | 5 | 11,25 % | 120 |
| A2 | 150/30/150/30 | feasible | 464,19 | 3,6 | 133 | 5 | 10,13 % | 360 |
| L1 | 150/30/150/30 | feasible | 464,53 | 5,5 | 135 | 5 | 7,3 % | 360 |
| L2 | 150/30/150/30 | feasible | 470,96 | 5,5 | 141 | 5 | 5,55 % | 360 |
| L3 | 150/30/150/30 | feasible | 473,66 | 3,33 | 142 | 5 | 5,33 % | 360 |
| S01 | 50/10/50/10 | feasible | 461,15 | 4 | 140 | 4 | 8,51 % | 110,3 |
| S02 | 50/10/50/10 | feasible | 459,36 | 4,6 | 140 | 5 | 10,32 % | 120 |
| S03 | 50/10/50/10 | feasible | 464,92 | 4,33 | 138 | 4 | 9,24 % | 110,2 |
| S04 | 50/10/50/10 | feasible | 464,14 | 4,33 | 146 | 5 | 8,92 % | 120 |
| S05 | 50/10/50/10 | feasible | 454,31 | 4 | 139 | 5 | 9,64 % | 120 |
| S06 | 50/10/50/10 | feasible | 456,91 | 4 | 136 | 5 | 12,02 % | 120 |
| S07 | 50/10/50/10 | feasible | 453,94 | 4 | 139 | 5 | 10,12 % | 120 |
| S08 | 50/10/50/10 | feasible | 462,36 | 4,6 | 146 | 5 | 10,57 % | 120 |
| S09 | 50/10/50/10 | feasible | 459,3 | 4,6 | 142 | 5 | 8,91 % | 120 |
| S10 | 50/10/50/10 | feasible | 464,13 | 4,8 | 142 | 5 | 6,67 % | 120 |

## 5.2 DPD + manual × Atridis

| Solução | Obj 1 (máx) | Obj 2 (máx) | Obj 3 (mín) | Obj 4 (mín) |
|---|---|---|---|---|
| DPD + manual | 429,52 | 1,2 | 139 | 5 |
| Execução 1 (120 s) | 457,36 | 5,33 | 134 | 5 |
| Execução 2 (360 s) | 464,19 | 3,6 | 133 | 5 |

## 5.2 Detalhe das etapas

| Execução | Etapa | Status | Limite | Gap | Valor da etapa | Valor final | Tempo [s] |
|---|---|---|---|---|---|---|---|
| A1 | Satisfação global | feasible | 515,19 | 11,25 % | 457,22 | 457,36 | 50,1 |
| A1 | Equilíbrio da satisfação | feasible | 5,5 | 3,09 % | 5,33 | 5,33 | 10 |
| A1 | Fragmentação global | feasible | 108 | 24,07 % | 134 | 134 | 49,9 |
| A1 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 10 |
| A2 | Satisfação global | feasible | 516,37 | 10,13 % | 464,07 | 464,19 | 150,1 |
| A2 | Equilíbrio da satisfação | feasible | 5,5 | 34,55 % | 3,6 | 3,6 | 30 |
| A2 | Fragmentação global | feasible | 121 | 9,92 % | 133 | 133 | 150,1 |
| A2 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 29,9 |

## 5.3 Detalhe das etapas

| Execução | Etapa | Status | Limite | Gap | Valor da etapa | Valor final | Tempo [s] |
|---|---|---|---|---|---|---|---|
| S01 | Satisfação global | feasible | 503,51 | 8,51 % | 460,65 | 461,15 | 50 |
| S01 | Equilíbrio da satisfação | feasible | 5,5 | 27,27 % | 4 | 4 | 10,1 |
| S01 | Fragmentação global | feasible | 105 | 33,33 % | 140 | 140 | 49,9 |
| S01 | Equilíbrio da fragmentação | optimal | 4 | 0 % | 4 | 4 | 0,3 |
| S02 | Satisfação global | feasible | 512,04 | 10,32 % | 459,21 | 459,36 | 50 |
| S02 | Equilíbrio da satisfação | feasible | 5,5 | 16,36 % | 4,6 | 4,6 | 10 |
| S02 | Fragmentação global | feasible | 111 | 26,13 % | 140 | 140 | 50 |
| S02 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 10 |
| S03 | Satisfação global | feasible | 512,14 | 9,24 % | 464,84 | 464,92 | 50 |
| S03 | Equilíbrio da satisfação | feasible | 5,5 | 21,27 % | 4,33 | 4,33 | 10 |
| S03 | Fragmentação global | feasible | 109 | 26,61 % | 138 | 138 | 50,1 |
| S03 | Equilíbrio da fragmentação | optimal | 4 | 0 % | 4 | 4 | 0,1 |
| L1 | Satisfação global | feasible | 501,12 | 7,3 % | 464,52 | 464,53 | 150,1 |
| L1 | Equilíbrio da satisfação | optimal | 5,5 | 0 % | 5,5 | 5,5 | 14,9 |
| L1 | Fragmentação global | feasible | 112 | 20,54 % | 135 | 135 | 162,7 |
| L1 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 32,4 |

## 5.3 Curtas (n = 10, 120 s) × longas (n = 3, 360 s)

| Objetivo | Execução | Média | Desvio padrão | Mínimo | Máximo |
|---|---|---|---|---|---|
| Satisfação global | 120 s | 460,05 | 4,01 | 453,94 | 464,92 |
| Satisfação global | 360 s | 469,72 | 4,69 | 464,53 | 473,66 |
| Equilíbrio da satisfação | 120 s | 4,33 | 0,31 | 4 | 4,8 |
| Equilíbrio da satisfação | 360 s | 4,78 | 1,25 | 3,33 | 5,5 |
| Fragmentação global | 120 s | 140,8 | 3,26 | 136 | 146 |
| Fragmentação global | 360 s | 139,33 | 3,79 | 135 | 142 |
| Equilíbrio da fragmentação | 120 s | 4,8 | 0,42 | 4 | 5 |
| Equilíbrio da fragmentação | 360 s | 5 | 0 | 5 | 5 |

Mann–Whitney exato, obj 1, longas > curtas: U = 29 de 30, p unilateral = 0,007.

## 5.3 Mesmo orçamento: melhor de 3 × 120 s contra 1 × 360 s

| Melhor das curtas | Obj 1 | Obj 2 | Obj 3 | Obj 4 | Longa | Obj 1 | Obj 2 | Obj 3 | Obj 4 | Vence (lexicográfico) |
|---|---|---|---|---|---|---|---|---|---|---|
| S01+S02+S03 → S03 | 464,92 | 4,33 | 138 | 4 | L1 | 464,53 | 5,5 | 135 | 5 | 3 × 120 s |
| S04+S05+S06 → S04 | 464,14 | 4,33 | 146 | 5 | L2 | 470,96 | 5,5 | 141 | 5 | 1 × 360 s |
| S07+S08+S09 → S08 | 462,36 | 4,6 | 146 | 5 | L3 | 473,66 | 3,33 | 142 | 5 | 1 × 360 s |
