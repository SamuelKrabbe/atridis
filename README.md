# Atridis

Atribui turmas a professores para a coordenação da FACOM/UFMS. Um modelo CP-SAT (Google
OR-Tools) respeita as regras da instituição e os limites de carga de cada professor, maximiza a
satisfação com a atribuição e mantém baixo o número de disciplinas diferentes por professor.

## Início rápido

```bash
./run.sh              # constrói e sobe tudo, depois abra http://localhost:8000
./run.sh dev up       # igual, com hot reload, em http://localhost:8080
./run.sh help         # todos os comandos
```

Funciona em Linux (apt, dnf, yum, zypper, pacman ou apk) e macOS (Homebrew). Se faltar Docker
ou Podman, o script oferece instalar um e pede confirmação antes de rodar `sudo`; se houver os
dois, pergunta qual usar.

No navegador, carregue as cinco planilhas (ou use *Importar tudo*) e clique em *Executar
otimizador*. O resultado pode ser exportado, comparado com outras soluções ou editado à mão e
reotimizado em torno das turmas fixadas.

Vai desenvolver? Comece por [Primeiros passos](docs/primeiros-passos.md).

## Como funciona

```text
planilhas CSV ──▶ DataLoader ──▶ Data ──▶ PDTFModel ──┬──▶ Reporter    tabelas de saída
(upload: S8)      S1–S7          V1–V5    4 etapas, S9 ├──▶ Checker     R1–R7 numa solução externa
                                                      └──▶ Evaluator   pontua uma solução externa
```

`Data` valida as planilhas e calcula os parâmetros do modelo, em especial `W_cp`, o peso de
atribuir a turma `c` ao professor `p`. `PDTFModel` impõe R1–R7 e otimiza quatro objetivos em
ordem. Detalhes em [O modelo](docs/model.md).

## Estrutura

```text
api/          FastAPI + OR-Tools, Python 3.14         api/README.md
ui/           React 19 + TypeScript + Chakra UI 3     ui/README.md
docs/         como o sistema funciona                 (índice abaixo)
experimentos/ execuções dos experimentos do cap. 5    uma pasta por data, com README
run.sh        constrói, sobe e para a stack (Docker ou Podman)
```

## Documentação

| Leia | Para |
| ---- | ---- |
| [Primeiros passos](docs/primeiros-passos.md) | entrar no projeto: rodar, mapa das pastas, por onde começar cada tarefa |
| [O modelo](docs/model.md) | regras R1–R7, objetivos, etapas e fatores de relaxação |
| [Idioma](docs/language.md) | o que fica em pt-BR e o que fica em inglês; glossário |
| [Resolução](docs/solving.md) | endpoints, ciclo de vida de uma execução, pular, interromper, pausar e continuar, edição de solução |
| [Validação e erros](docs/validation.md) | códigos de regra, o que cada camada verifica, como um erro chega à tela |
| [Testes](docs/testing.md) | rodar os testes, adicionar um dataset, achar o teste de cada coisa |
| [Desenvolvimento](docs/development.md) | rodar sem contêineres, deploy, regras de comentário |

## Verificações

```bash
cd api && ruff check . && mypy src app.py main.py && pytest
cd ui  && npm run lint && npm test && npm run build
```

Todas rodam no CI em pull requests e em pushes para `main`.
