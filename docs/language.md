# Language

Everything a user reads is pt-BR. Everything a developer reads is English.

| pt-BR | English |
| ----- | ------- |
| screen text, buttons, table headers, chart labels | identifiers, comments, docstrings, log lines, CLI `--help` |
| validation and solver messages (`user_message`, `Problem` prose) | exception `message`s |
| report column names, headers of every exported CSV or JSON | API payload keys and query parameters |
| status labels (`ótima`, `inviável`…) | every enum value the code routes on |

The enum values that stay English include `Code` (`S1`–`S9`, `V1`–`V5`, `R1`–`R7`, `A1`–`A3`,
`PRE`, `FIX`, `GEN`), `Sheet` (its values are UI tab ids), `ErrorTarget` fields, and the CP-SAT
statuses `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN`, `MODEL_INVALID`. `utils/statusLabels.ts`
maps the statuses for display.

There is no i18n library and no language switcher: one audience, one language. Write new
strings in Portuguese directly, in the file that uses them. Portuguese runs 20–30% longer than
English, so a new string is also a layout change: check it at 1366px.

## Report column names are keys

`SolutionReporter` (`api/src/model/reporter.py`) emits the column names, the UI indexes the
exact strings (`ui/src/components/results/columnLayouts.ts`, `utils/histograms.ts`,
`pages/ComparisonPage.tsx`), and they become the exported file's headers. When one key does
not match, `resolveColumns` silently falls back to a flat, ungrouped table.

Rename a column on both sides in the same commit. The same holds for the metric names in the
global-results table, which `ObjectiveLadder.tsx` rebuilds by template
(`Limite obj 1 (Satisfação global)`), and for the per-solution comparison prefixes
(`Peso [nome]`), which `histograms.ts` splits on.

## Glossary

One concept, one term, everywhere. The terms come from the monografia, which is the
authority; look a missing term up there before inventing one.

| Concept | pt-BR | Note |
|---|---|---|
| teaching load, per semester | carga horária atribuída por semestre | report shows `(STL_p1)`, `(STL_p2)` |
| minimum teaching load | carga horária mínima | group heading shows `(STL_min)` |
| annual average load | carga horária atribuída — média | annual figure divided by 2 |
| teaching overload | carga horária excedente | report shows `(TO_p)`, bound `(TO_max)` |
| imbalance | desbalanceamento | report shows `(Δ_p)`, bound `(Δ_max)`; `Δ` is U+0394 |
| distinct disciplines | disciplinas diferentes | report shows `(N_p)`; preassigned classes and PDS left out |
| preassigned disciplines | disciplinas pré-atribuídas | report shows `(pre_p)`: non-PDS ones reached only through a preassignment |
| teaches PDS | leciona PDS | report shows `(PDS_p)`, 1 or 0; `N + PRE + PDS`, as the UI shows it, counts each discipline once |
| assignment weight, per class | peso da atribuição | `(W_cp)` |
| average assignment weight | peso anual médio | report shows `(W_p)` |
| preassignment | pré-atribuição | the class's `Professor pré-atribuído` cell |
| objective 1 | satisfação global | stage label, `model.py` |
| objective 2 | equilíbrio da satisfação | |
| objective 3 | fragmentação global | |
| objective 4 | equilíbrio da fragmentação | |
| solver | otimizador | |
| stage | etapa | |
| run | execução | |
| bound | limite | |
| gap | gap | kept in English, as the monografia does |
| relaxation factor | fator de relaxação | never "relaxamento" |
| sheet | planilha | |
| record / row | registro | |
| slack | folga | the share a stage may give up, `1 - fator` |
| bulk import | Importar tudo | the header button and its dialog |
| solver status | ótima, viável, inviável, avaliada, interrompida, pulada, pendente, em execução | display only; the values stay English |

A model symbol already shown in a label stays exactly as it is: never translated, never
re-lettered (`TO_p` does not become `CHE_p`). Labels that carry no symbol do not gain one.
