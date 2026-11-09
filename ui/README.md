# Atridis — Frontend

React 19 + TypeScript + Chakra UI 3, com Vite. Página única com abas, sem router. Modelo e API
estão em [docs/](../docs/).

## Estrutura

```text
src/
├── App.tsx           página única, alterna entre abas
├── DataContext.tsx   estado compartilhado entre abas
├── main.tsx          ponto de entrada
├── api/client.ts     toda chamada à API e seus tipos
├── components/       widgets compartilhados; results/ tabelas e gráficos, edit/ o editor de solução
├── pages/            uma por aba
├── hooks/
├── theme/
├── types/
├── utils/
└── assets/
```

`@` é alias de `src/`.

## Páginas de execução

`SolverSetupPage`, `EvaluationPage` e `ComparisonPage` enviam as cinco planilhas, esperam e
mostram um resultado ou uma lista de problemas com atalhos para a célula. `api/client.ts`
serializa as planilhas e os limites das restrições igual para os três endpoints (uma sexta
planilha entra em um só lugar) e transforma toda resposta não-OK em `ApiError` com os
problemas da API.

Trocar de aba desmonta a página, então o que precisa sobreviver vai para o `sessionStorage`:
`useRunOutcome(prefix)` guarda resultado e falha, e `SolverSetupPage` guarda o id da
execução, para que voltar à aba ou recarregar retome a consulta. Avaliação e Comparação
descartam suas chaves no reload, porque os arquivos enviados não sobrevivem a ele.

`SolverSetupPage` consulta `fetchSolveStatus` uma vez por segundo; `SolveProgress` interpola a
barra entre as consultas e envia pular/interromper por `commandSolve`.

## Editor de solução

"Editar solução", em uma execução concluída ou numa solução avaliada, abre
`components/edit/SolutionEditor.tsx`, que busca o contexto (`POST /edit/context`, em cache pelo
fingerprint dos dados), monta o `EditModel` e abre o `EditorWorkspace`. Este guarda o estado e
os painéis em duas abas, "Edição" e "Resultados" (`utils/edit/tabs.ts`), as duas sempre
montadas; a atribuição fica num `History`, salvo no sessionStorage pelo job id a cada mudança.
"Reotimizar o resto" (`hooks/useReoptimization.ts`) reenvia o snapshot da execução a `/solve`
com as turmas fixadas no CSV `fixed`, consulta pelo mesmo `useSolveJobPolling` e entrega o
resultado ao `ReoptimizeDialog` como proposta; aceitá-la vira uma única `Op`, que se desfaz. O
lado da API está em [Edição de solução](../docs/solving.md#edição-de-solução).

O editor não chama a API para pontuar um movimento: `utils/edit/` recalcula tudo no navegador
a partir do contexto. `stats.ts` faz cargas, `W_p`, a célula `N + PRE + PDS`, R3–R7 e os
quatro objetivos; `candidates.ts` diz quem pode assumir uma turma; `history.ts` cuida de
desfazer e das turmas fixadas. São funções puras; mantenha o React fora de `utils/edit/`, cujos
testes rodam em Node sem DOM.

Cada regra existe duas vezes, no otimizador e aqui, e duas guardas mantêm as cópias iguais:

* `api/tests/test_edit_formulas.py` transcreve `stats.ts` em Python e compara com Reporter,
  Checker e Evaluator; falha no CI quando o lado do otimizador muda.
* `utils/edit/consistency.ts` roda ao abrir o editor: se os números do navegador para a solução
  intocada não baterem com os relatórios da execução, mostra um aviso vermelho e loga a
  divergência no console.

Mudar uma regra, limite ou objetivo exige três edições no mesmo commit: o otimizador,
`utils/edit/` e `reference()` em `test_edit_formulas.py`. Arredonde com `roundHalfEven`
(`format.ts`), igual ao `round` do Python; `Math.round` e `toFixed` divergem dos relatórios.

A aba "Resultados" e "Exportar tudo" são a exceção: enviam a solução em edição a `/evaluate`
(`hooks/useEditorEvaluation.ts`, uma vez por atribuição, com cache) e mostram as tabelas que a
aba de avaliação mostraria. Uma solução com violações R3–R7 não passa na avaliação, e o pacote
leva só a solução.

Cada tela de resultados tem um só "Exportar tudo", no cabeçalho, com planilhas e gráficos em
grupos (`utils/exportAll.ts`). Gráficos só existem desenhados: o menu espera o Recharts
desenhá-los (`collectCharts`), e no editor troca antes para a aba "Resultados". As barras não
animam, senão o arquivo sairia com elas pela metade.

O editor usa os dados que a execução recebeu, mesmo que as planilhas tenham mudado depois. No
envio, `SolverSetupPage` guarda em memória um `SolveSnapshot` do payload e grava `RunMeta` (id
da execução, impressão digital do payload, configurações das etapas) em `solver_run_meta`.
Após um reload, o editor reconstrói o snapshot das planilhas atuais e só abre se a impressão
digital bater. `EvaluationPage` faz o mesmo em `eval_meta`, com um id próprio no lugar do job
id e as configurações das etapas do momento da avaliação; um reload apaga a avaliação e seu
rascunho. Chaves de armazenamento:

| Chave | Onde | Guarda |
| ----- | ---- | ------ |
| `solver_run_meta` | `sessionStorage` | `RunMeta` da última execução |
| `eval_meta` | `sessionStorage` | `RunMeta` da última avaliação |
| `edit_draft_<jobId>` | `sessionStorage` | o rascunho; sobrevive a sair do editor |
| `edit_draft_summary_<jobId>` | `sessionStorage` | resumo do rascunho para a página de configuração |
| `atridis-editar-paineis` | `localStorage` | larguras dos painéis |

O editor redesenha a cada candidato sob o cursor. Quebrar uma destas regras deixa ele lento,
sem falhar nenhum teste:

* `allStats` reaproveita o objeto de todo professor que a mudança não tocou, e painéis e
  linhas são `memo`izados nesses objetos;
* todo handler passado a um painel é estável (`useStableCallback`), senão o `memo` não serve;
* linhas de listas longas (`ProfessorList`) são elementos simples estilizados por um bloco
  `css`, sem props de estilo do Chakra;
* trocar de aba não re-renderiza os relatórios de `EditorResults` (centenas de ms): o elemento
  é memoizado e a mesma resposta em cache mantém o mesmo objeto, senão a transição pula.

Avisos informativos vão ao `Snackbar` do editor, um por vez; erros e alertas usam o toaster do
app.

## Comparação

`ComparisonPage` nomeia cada solução pelo nome do arquivo sem extensão; a API recusa dois
nomes iguais. A tabela global é transposta, uma métrica por linha, na ordem de
`GLOBAL_METRICS`. Uma solução que viola uma regra rígida mostra `FAILED`, o motivo na linha
`Motivo`, e fica fora da tabela por professor. As colunas dessa tabela chegam como
`<Métrica> [<solução>]`; `splitProfessorColumn` as separa casando pelos nomes de métrica
conhecidos, então colchetes no nome da solução não atrapalham.

## Padrões

`src/defaults.json` é o ponto de partida de um navegador novo: limites das restrições,
orçamentos e fatores de relaxação das etapas e categorias de professor. Repete `SolverDefaults`
de `api/src/config.py`; `api/tests/test_ui_defaults.py` falha se os dois divergirem.

A configuração de uma execução fica no `sessionStorage`, uma cópia por aba do navegador. A
exceção é o `SettingsDialog`: categorias e orçamentos salvos ali vão ao `localStorage` e valem
para toda aba nova. Um orçamento salvo igual ao padrão é guardado como ausente, para que uma
mudança futura no padrão chegue a esse navegador.

## Desenvolvimento

```bash
npm install
npm run dev        # Vite com HMR em :8080
npm run build      # tsc -b e build de produção em dist/
npm run lint
npm test           # Vitest, uma vez
npm run preview    # serve o dist/
```

A porta 8080 é fixa (`strictPort` em `vite.config.ts`): se estiver ocupada, a subida falha.
`/api/*` vai por proxy para `VITE_API_PROXY_TARGET` (padrão `http://localhost:8000`) sem o
prefixo `/api`. `ANALYZE=true` inclui no build o visualizador de bundle, que grava
`stats.html` e abre um navegador.

Em produção, o `Dockerfile` constrói `dist/` e o serve pelo nginx na porta 80, que também faz
proxy de `/api/` para a API (`nginx.conf`).
