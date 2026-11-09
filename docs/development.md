# Desenvolvimento

## Rodando a stack

```bash
./run.sh              # constrói e sobe, igual a ./run.sh up
./run.sh dev up       # Vite e os fontes montados, para hot reload
./run.sh status       # o que está rodando e se a interface responde
./run.sh logs api     # acompanha os logs de um serviço
./run.sh restart      # reconstrói e sobe de novo
./run.sh down         # para e remove os contêineres
./run.sh clean        # para e apaga imagens e volumes do projeto
./run.sh help         # todos os comandos e opções
```

`dev` pode preceder qualquer comando (`./run.sh dev down`). A saída de build e dos servidores
vai para `atridis-run-<uid>.log` no diretório temporário; `-v` mostra no terminal e `-d` deixa
os contêineres em segundo plano.

São três serviços: `redis` (guarda as execuções de `/solve`), `api` e `ui`. Só `ui` publica
porta no host: `:8000` (`docker-compose.yaml`) ou `:8080` (`docker-compose.dev.yaml`). O nginx
dela serve o frontend e faz proxy de `/api/` para a API, então o navegador vê uma única origem.
`ui/nginx.conf` também limita a requisição a 10 MB e envia os cabeçalhos de segurança
(`X-Frame-Options`, um `Content-Security-Policy` que só admite a própria origem e o Google
Fonts, entre outros). O compose de dev publica ainda o Redis em `127.0.0.1`, para inspeção.

A API precisa rodar em um único processo (`--workers 1` em `api/Dockerfile`); ver
[Resolução](solving.md#reinicializações).

## Sem contêineres

Os comandos estão em [api/README.md](../api/README.md#desenvolvimento) e
[ui/README.md](../ui/README.md#desenvolvimento). Suba um Redis local para usar `/solve`.
As verificações estão no [README da raiz](../README.md#verificações) e os testes em
[Testes](testing.md).

## Comentários e docstrings

Comentários, docstrings e documentação são pt-BR ([Idioma](language.md)) e seguem os guias do
Google: [Python §3.8](https://google.github.io/styleguide/pyguide.html#s3.8-comments-and-docstrings)
e [TypeScript](https://google.github.io/styleguide/tsguide.html#comments-and-documentation).

**Ambos.** Um comentário diz só o que o código não diz: uma restrição, uma armadilha, uma
invariante que o leitor quebraria, uma constante medida. Nunca narre a linha de baixo nem a
história do código. Não apague: os marcadores de notação da monografia em `model.py` e
`data.py` (`R1`–`R7`, `V1`–`V5`), a convenção de linha CSV `+2`, por que `R2` é estrutural, por
que `W_min`/`N_max` são igualdades, a ordem das regras de `W_cp` e o fator `SCALE`. Sem texto
de licença.

**`api/`.** Todo arquivo abre com uma docstring de módulo, com o resumo na linha do `"""`.
Comentários e docstrings em até 80 colunas (ruff `W505`); código em até 100. Docstring no
estilo Google na API pública, em funções grandes e em lógica não óbvia. `Args:`, `Returns:` e
`Raises:` dão significado e restrições, nunca tipos, e `Raises:` lista o que a função de fato
lança. Classes com estado levam `Attributes:`, exceto `Data`, cujos parâmetros são
documentados nas atribuições de `_build_params()`, na notação da monografia.

**`ui/`.** Sem limite de coluna; siga a largura do arquivo. `/** JSDoc */` para quem chama,
`//` para notas de implementação, sem tipos no JSDoc. JSDoc só em export ou campo de interface
cujo nome e assinatura não bastam.

**Testes.** Os nomes são frases completas, então funções de teste não levam docstring, salvo
para registrar por que um caso importa. Docstrings de módulo ficam.
