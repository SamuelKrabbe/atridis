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
| A1 | 50/10/50/10 | feasible | 454,05 | 3,6 | 137 | 5 | 9,81 % | 120 |
| A2 | 375/75/375/75 | feasible | 474,6 | 5,5 | 144 | 5 | 4,08 % | 900 |
| L1 | 375/75/375/75 | feasible | 464,14 | 5,5 | 134 | 5 | 6,55 % | 899,9 |
| S01 | 50/10/50/10 | feasible | 461,49 | 3,33 | 140 | 5 | 8,34 % | 120 |
| S02 | 50/10/50/10 | feasible | 460,91 | 4,33 | 149 | 5 | 7,96 % | 120 |
| S03 | 50/10/50/10 | feasible | 467,39 | 4,8 | 142 | 5 | 10,19 % | 120 |

## 5.2 DPD + manual × Atridis

| Solução | Obj 1 (máx) | Obj 2 (máx) | Obj 3 (mín) | Obj 4 (mín) |
|---|---|---|---|---|
| DPD + manual | 429,52 | 1,2 | 139 | 5 |
| Execução 1 | 454,05 | 3,6 | 137 | 5 |
| Execução 2 | 474,6 | 5,5 | 144 | 5 |

## 5.2 Detalhe das etapas

| Execução | Etapa | Status | Limite | Gap | Valor da etapa | Valor final | Tempo [s] |
|---|---|---|---|---|---|---|---|
| A1 | Satisfação global | feasible | 502,29 | 9,81 % | 453,03 | 454,05 | 50,1 |
| A1 | Equilíbrio da satisfação | feasible | 5,5 | 34,55 % | 3,6 | 3,6 | 10 |
| A1 | Fragmentação global | feasible | 104 | 31,73 % | 137 | 137 | 49,9 |
| A1 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 10 |
| A2 | Satisfação global | feasible | 494,81 | 4,08 % | 474,6 | 474,6 | 375,1 |
| A2 | Equilíbrio da satisfação | optimal | 5,5 | 0 % | 5,5 | 5,5 | 0,1 |
| A2 | Fragmentação global | feasible | 115 | 25,22 % | 144 | 144 | 437,4 |
| A2 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 87,4 |

## 5.3 Detalhe das etapas

| Execução | Etapa | Status | Limite | Gap | Valor da etapa | Valor final | Tempo [s] |
|---|---|---|---|---|---|---|---|
| S01 | Satisfação global | feasible | 503,38 | 8,34 % | 461,41 | 461,49 | 50,1 |
| S01 | Equilíbrio da satisfação | feasible | 5,5 | 39,45 % | 3,33 | 3,33 | 10 |
| S01 | Fragmentação global | feasible | 105 | 33,33 % | 140 | 140 | 49,9 |
| S01 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 10 |
| S02 | Satisfação global | feasible | 500,79 | 7,96 % | 460,91 | 460,91 | 50 |
| S02 | Equilíbrio da satisfação | feasible | 5,5 | 21,27 % | 4,33 | 4,33 | 10 |
| S02 | Fragmentação global | feasible | 108 | 37,96 % | 149 | 149 | 50 |
| S02 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 10 |
| S03 | Satisfação global | feasible | 520,26 | 10,19 % | 467,24 | 467,39 | 50 |
| S03 | Equilíbrio da satisfação | feasible | 5,5 | 12,73 % | 4,8 | 4,8 | 10 |
| S03 | Fragmentação global | feasible | 108 | 31,48 % | 142 | 142 | 50 |
| S03 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 10 |
| L1 | Satisfação global | feasible | 496,54 | 6,55 % | 464,04 | 464,14 | 375,4 |
| L1 | Equilíbrio da satisfação | feasible | 5,5 | 9,09 % | 5 | 5,5 | 75 |
| L1 | Fragmentação global | feasible | 114 | 17,54 % | 134 | 134 | 374,7 |
| L1 | Equilíbrio da fragmentação | feasible | 4 | 25 % | 5 | 5 | 74,9 |

## 5.3 Melhor de 3 curtas (360 s no total) × 1 longa (900 s)

| Solução | Obj 1 (máx) | Obj 2 (máx) | Obj 3 (mín) | Obj 4 (mín) |
|---|---|---|---|---|
| Melhor de S01+S02+S03 (S03) | 467,39 | 4,8 | 142 | 5 |
| L1 | 464,14 | 5,5 | 134 | 5 |

Vence pela ordem lexicográfica: melhor das curtas.

## 5.3 Todas as execuções de 120 s (n = 15) × 900 s (n = 2)

As de 120 s incluem 11 da rodada de 2026-10-01, com o mesmo otimizador e a mesma configuração (50/10/50/10, sem folga).

| Métrica | Execução | Média | Desvio padrão | Mínimo | Máximo |
|---|---|---|---|---|---|
| Satisfação global | 120 s | 460,11 | 4,18 | 453,94 | 467,39 |
| Satisfação global | 900 s | 469,37 | 7,4 | 464,14 | 474,6 |
| Equilíbrio da satisfação | 120 s | 4,31 | 0,51 | 3,33 | 5,33 |
| Equilíbrio da satisfação | 900 s | 5,5 | 0 | 5,5 | 5,5 |
| Fragmentação global | 120 s | 140,67 | 4,01 | 134 | 149 |
| Fragmentação global | 900 s | 139 | 7,07 | 134 | 144 |
| Equilíbrio da fragmentação | 120 s | 4,87 | 0,35 | 4 | 5 |
| Equilíbrio da fragmentação | 900 s | 5 | 0 | 5 | 5 |
| Gap obj 1 [%] | 120 s | 9,5 | 1,35 | 6,67 | 12,02 |
| Gap obj 1 [%] | 900 s | 5,31 | 1,75 | 4,08 | 6,55 |

Mann–Whitney exato, obj 1, 900 s > 120 s: U = 27 de 30, p unilateral = 0,0368.

## 5.3 Satisfação global por duração, as duas rodadas

| Duração | n | Média | Desvio padrão | Mínimo | Máximo | ≥ 470 |
|---|---|---|---|---|---|---|
| 120 s | 15 | 460,11 | 4,18 | 453,94 | 467,39 | 0 |
| 360 s | 4 | 468,33 | 4,72 | 464,19 | 473,66 | 2 |
| 900 s | 2 | 469,37 | 7,4 | 464,14 | 474,6 | 1 |
