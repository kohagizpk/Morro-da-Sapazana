# 1.2.1 · Conferir criar e listar servidores

Use depois de o Claude entregar a 1.2.1. Nesta etapa só existe a API: o aplicativo ainda não mostra servidores. Aqui, "servidor" é o espaço de uma comunidade dentro do Sapazana.

O teste roda num banco temporário, que é apagado no fim. Ele não abre nenhuma porta, então não usa a 3000 nem o seu servidor de sempre. O banco pessoal em `apps/server/data` não é usado.

Abra um terminal na pasta que contém ROADMAP.md. Se usar fish, digite `bash` antes dos blocos abaixo.

## 1. Testes automáticos

```bash
npm ci && npm run typecheck && npm run test:server && npm run test:desktop
```

Espere `ℹ fail 0` nas duas suítes. Os testes novos aparecem como “servidores: migração e persistência” e “POST e GET /servers”.

## 2. Teste simples, passo a passo

Copie o bloco inteiro, inclusive a última linha `NODE`.

```bash
node --conditions=sapazana-fonte --input-type=module <<'NODE'
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "./apps/server/src/app.ts";
const pasta = mkdtempSync(join(tmpdir(), "sapazana-teste-"));
const app = await construirApp({ caminhoBanco: join(pasta, "teste.sqlite") });
const pedir = async (method, url, bearer, corpo) => {
  const r = await app.inject({ method, url, headers: bearer ? { authorization: bearer } : {}, payload: corpo });
  return [r.statusCode, r.json()];
};
const conta = async (username) => {
  await pedir("POST", "/auth/register", null, { username, password: "Senha ficticia 123" });
  const [, login] = await pedir("POST", "/auth/login", null, { username, password: "Senha ficticia 123" });
  return "Bearer " + login.accessToken;
};
try {
  const ana = await conta("ana_teste");
  const bia = await conta("bia_teste");
  console.log("1. Lista da Ana antes de criar:", await pedir("GET", "/servers", ana));
  console.log("2. Ana cria:", await pedir("POST", "/servers", ana, { name: "  Morro dos Sapos 🐸  " }));
  console.log("3. Ana cria outro com o mesmo nome:", (await pedir("POST", "/servers", ana, { name: "Morro dos Sapos 🐸" }))[0]);
  console.log("4. Lista da Ana:", JSON.stringify((await pedir("GET", "/servers", ana))[1], null, 1));
  console.log("5. Lista da Bia:", await pedir("GET", "/servers", bia));
  console.log("6. Nome vazio:", await pedir("POST", "/servers", ana, { name: "   " }));
  console.log("7. Tentando escolher o dono:", await pedir("POST", "/servers", bia, { name: "x", ownerId: "outra" }));
  console.log("8. Sem login:", await pedir("GET", "/servers", null));
} finally {
  await app.close();
  rmSync(pasta, { recursive: true, force: true });
  console.log("Banco de teste apagado.");
}
NODE
```

Resultado esperado:

1. `[ 200, { servers: [] } ]`: a lista começa vazia.
2. `201` e um `server` com `id` aleatório, `name: 'Morro dos Sapos 🐸'` (sem os espaços das pontas), a data e `isOwner: true`.
3. `201`: nomes podem se repetir.
4. Os dois servidores da Ana, do mais antigo para o mais novo, com `isOwner: true`.
5. `[ 200, { servers: [] } ]`: a Bia não vê os servidores da Ana.
6. `400` com a explicação do nome.
7. `400`: o cliente não escolhe dono, membros nem permissões.
8. `401` com “Sessão inválida ou expirada.”.
9. A última linha é “Banco de teste apagado.”.

## Resultado da revisão

- **Testes automáticos:** 252 do servidor (19 novos) e 272 do desktop.
- **Transação:** com a criação feita em dois passos separados, o teste de falha no vínculo deixava um servidor sem dono na lista de membros e falhava. Com a transação, nada fica gravado.
- **Teste simples acima:** rodou como descrito.
- **Fora desta etapa:** exclusão, convites, cargos, canais, interface do desktop e limite de criações por conta.
