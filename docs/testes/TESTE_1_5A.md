# 1.5a · Piloto na Square Cloud

O pacote contém o servidor compilado, as dependências declaradas e as migrações. Use uma aplicação nova e apenas dados fictícios. O banco de teste começa vazio e fica em `dados-piloto/sapazana.sqlite`.

## Preparar e enviar

Para gerar outro pacote, execute na raiz do projeto.

```bash
bash scripts/empacotar-piloto-square.sh "$HOME/Downloads/Morro-da-Sapazana-Piloto-Square.zip"
```

Envie o ZIP na [página de upload da Square Cloud](https://squarecloud.app/en/dashboard/new). O pacote usa o runtime recomendado, 512 MB e um subdomínio gerado para o piloto. Veja o [guia oficial de deploy Fastify](https://docs.squarecloud.app/en/tutorials/api/fastify).

Na seção de [variáveis de ambiente](https://docs.squarecloud.app/en/platform/environment-variables) da aplicação, configure `SAPAZANA_PILOTO` com um segredo aleatório de 64 caracteres hexadecimais. Para gerar no seu próprio terminal:

```bash
node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
```

Guarde o segredo em um gerenciador de senhas. Sem ele o processo recusa a inicialização. Depois de salvar a variável, inicie o piloto e confira nos logs a linha “Piloto pronto” com a versão do Node. Somente a rota de saúde é acessível sem o segredo. O fluxo de teste usa um cliente de terminal. A configuração do app desktop para o ambiente publicado fica para as etapas seguintes.

## Conferir o deploy e a persistência

Na raiz do projeto, informe a URL HTTPS mostrada no painel no lugar de `https://seu-subdominio.squareweb.app`. O comando `read` aguarda o segredo sem exibi-lo.

```bash
read -rs SAPAZANA_PILOTO; export SAPAZANA_PILOTO
node scripts/testar-piloto-square.mjs https://seu-subdominio.squareweb.app criar
```

Espere a confirmação de HTTP, Argon2id, SQLite e WSS. O teste cria uma conta e uma comunidade fictícias. Reinicie a aplicação no painel e repita com `conferir` no mesmo terminal. O teste deve reencontrar a comunidade sem recriá-la.

```bash
node scripts/testar-piloto-square.mjs https://seu-subdominio.squareweb.app conferir
unset SAPAZANA_PILOTO
```

O teste local passou com o ZIP extraído em uma pasta nova, Node 26.15.0, dependências instaladas do lockfile, migrações, login, WebSocket e SQLite após reinício. O teste remoto foi confirmado no piloto descrito abaixo.


## Resultado na Square Cloud

Em 17 de dezembro de 2026, a aplicação [Morro da Sapazana Piloto](https://squarecloud.app/pt-br/dashboard/applications/8ba7ce2e338a49a788d553855ba21638) iniciou no plano Hobby com 512 MB alocados e Node v26.15.0. O painel exibiu cerca de 93 MB em uma leitura inicial. É uma medição do piloto, com carga baixa.

- A rota de saúde respondeu em HTTPS. A API recusou o acesso sem a chave do piloto.
- Uma conta e uma comunidade fictícias foram criadas. Login com Argon2id e autenticação WSS na primeira mensagem passaram.
- Após reiniciar pelo painel, um novo login reencontrou a comunidade e o WSS voltou a autenticar. O SQLite preservou os dados nesse reinício.
- O npm avisou que bloqueou o script de instalação do Argon2. O binário distribuído pelo pacote funcionou. Nenhuma liberação do script foi aplicada.

Backup, restauração do banco e limites por IP atrás do proxy seguem na 1.5b.
