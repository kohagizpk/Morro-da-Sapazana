# @sapazana/shared

Regras e tipos que o servidor (`apps/server`) e o desktop (`apps/desktop`) precisam ter iguais:

- formato do UUID das contas;
- nome de usuário digitado (3 a 32 letras ASCII, números ou `_`, só sem espaços externos) e nome canônico em minúsculas devolvido pela API;
- limites da senha de cadastro (8 a 128 pontos de código Unicode, sem aparar, normalizar ou cortar) e recusa de Unicode quebrado;
- perfil (1.1d.1): nome de exibição de 1 a 64 pontos de código, sem espaços externos e numa linha só; bio de 0 a 500 pontos de código, com quebras de linha; os dois recusam Unicode quebrado e controles invisíveis;
- nome de servidor (1.2.1): mesmas regras do nome de exibição, e nomes podem se repetir;
- tipos `Credenciais`, `Usuario`, `Perfil` e `Servidor`.

O pacote não tem dependências. Ele não importa React, Tauri, Node, Fastify, SQLite, Argon2 nem lê variáveis de ambiente. As funções devolvem códigos, e cada aplicação escreve as próprias mensagens. O código usa apenas recursos do ES2022 para funcionar igual no Node, no WebKitGTK e no WebView2.

## Como cada comando encontra o pacote

O `package.json` aponta para dois arquivos:

| Quem usa | Arquivo usado | Precisa compilar antes? |
| --- | --- | --- |
| Vite (`npm run dev:desktop`, `npm run build`), testes do desktop, `npm run dev:server` e `npm run typecheck` | `src/index.ts`, pela condição `sapazana-fonte` | Não |
| Servidor compilado (`npm start`, testes do servidor e servidor portátil) | `dist/index.js` | Sim. O `npm run build` do servidor compila o shared primeiro |

A condição `sapazana-fonte` aparece em `apps/desktop/vite.config.ts`, nos dois `tsconfig.json` e nos scripts que rodam o Node direto no código-fonte. A pasta `dist/` é ignorada pelo Git.

Para compilar só o pacote, rode na raiz do projeto:

```bash
npm run build -w @sapazana/shared
```

## Servidor portátil

O servidor compilado importa `@sapazana/shared`. Dentro do projeto, o npm resolve esse nome por um link para `packages/shared`. Esse link não existe na pasta distribuída. Por isso, o pacote precisa ir junto como uma pasta de verdade em `node_modules/@sapazana/shared`, contendo apenas `package.json` e `dist/`.

1. Na raiz do projeto, compile o servidor. O comando também compila o shared.

   ```bash
   npm run build -w @sapazana/server
   ```

2. Gere o pacote do shared. O arquivo `sapazana-shared-0.0.0.tgz` aparece na pasta indicada e leva apenas `package.json`, `README.md` e `dist/`.

   ```bash
   npm pack -w @sapazana/shared --pack-destination CAMINHO_DA_PASTA_DO_SERVIDOR
   ```

3. Na pasta do servidor portátil, mantenha `dist/`, `drizzle/` e uma cópia do `package.json` de `apps/server`. Instale as dependências de produção a partir do pacote gerado:

   ```bash
   npm install --omit=dev ./sapazana-shared-0.0.0.tgz
   ```

   O npm troca a versão de `@sapazana/shared` no `package.json` da pasta por `file:sapazana-shared-0.0.0.tgz` e extrai uma cópia real em `node_modules/@sapazana/shared`. As demais dependências vêm do registro do npm. O `argon2` já traz o binário do Windows x64.

4. Para atualizar uma pasta portátil que já tem `node_modules`, basta copiar `packages/shared/package.json` e `packages/shared/dist/` para `node_modules/@sapazana/shared/`. Não use atalho nem link simbólico.

5. Confira na pasta do servidor portátil. A resposta esperada é `function`.

   ```bash
   node -e "import('@sapazana/shared').then((m) => console.log(typeof m.nomeCanonico))"
   ```

O pacote é privado e não está publicado no npm. Nunca rode `npm install @sapazana/shared` fora deste projeto. Um pacote com o mesmo nome no registro público seria de outra pessoa.
