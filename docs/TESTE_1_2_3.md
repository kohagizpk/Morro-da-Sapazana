# 1.2.3 · Conferir os convites (API)

Use depois de o Claude entregar a 1.2.3. Nesta etapa só existe a API: o aplicativo ainda não mostra convites.

- O dono gera um convite, recebe um código e o repassa aos amigos.
- Cada amigo usa o código para entrar no servidor.
- O código vale 24 horas e serve para várias pessoas. O dono pode revogar o convite antes disso.
- Quem já entrou continua no servidor mesmo depois que o convite vence ou é revogado.

O teste roda num banco temporário, que é apagado no fim. Ele não abre nenhuma porta, então não usa a 3000 nem o seu servidor de sempre. O banco pessoal em `apps/server/data` não é usado. O roteiro nunca mostra o código do convite na tela.

Abra um terminal na pasta que contém ROADMAP.md. Se usar fish, digite `bash` antes dos blocos abaixo.

## 1. Testes automáticos

```bash
npm ci && npm run typecheck && npm run test:server && npm run test:desktop
```

Espere `ℹ fail 0` nas duas suítes. Os testes novos aparecem como “convites: migração e persistência”, “convites: gerar, listar e revogar”, “convites: entrar no servidor” e “convites: sessão e limites”.

## 2. Teste simples, passo a passo

Copie o bloco inteiro, inclusive a última linha `NODE`. O relógio do teste é controlado: o passo 9 “avança” 24 horas sem esperar.

```bash
node --conditions=sapazana-fonte --input-type=module <<'NODE'
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "./apps/server/src/app.ts";
const pasta = mkdtempSync(join(tmpdir(), "sapazana-convites-"));
console.log("Pasta temporária desta execução:", pasta);
let relogio = Date.now();
const app = await construirApp({ caminhoBanco: join(pasta, "teste.sqlite"), agora: () => relogio });
const pedir = async (method, url, bearer, corpo) => {
  const r = await app.inject({ method, url, headers: bearer ? { authorization: bearer } : {}, payload: corpo });
  return [r.statusCode, r.body === "" ? "(sem corpo)" : r.json()];
};
const conta = async (username) => {
  await pedir("POST", "/auth/register", null, { username, password: "Senha ficticia 123" });
  const [, login] = await pedir("POST", "/auth/login", null, { username, password: "Senha ficticia 123" });
  return "Bearer " + login.accessToken;
};
const nomes = async (bearer) => (await pedir("GET", "/servers", bearer))[1].servers.map((s) => `${s.name} (dono: ${s.isOwner})`);
try {
  const ana = await conta("ana_teste");
  const bia = await conta("bia_teste");
  const caio = await conta("caio_teste");
  const [, { server }] = await pedir("POST", "/servers", ana, { name: "Morro dos Sapos 🐸" });
  const base = `/servers/${server.id}/invites`;

  const [status, { invite }] = await pedir("POST", base, ana);
  console.log("1. Ana gera um convite:", status, "| código com", invite.code.length, "caracteres | vale até", invite.expiresAt);
  console.log("2. Lista de convites da Ana:", JSON.stringify(await pedir("GET", base, ana)));
  console.log("3. Bia tenta ver os convites da Ana:", await pedir("GET", base, bia));
  console.log("4. Bia entra pelo código:", JSON.stringify(await pedir("POST", "/invites/accept", bia, { code: invite.code })));
  console.log("5. Bia entra de novo:", (await pedir("POST", "/invites/accept", bia, { code: invite.code }))[0]);
  console.log("6. Servidores da Bia:", await nomes(bia));
  console.log("7. Código inventado:", await pedir("POST", "/invites/accept", caio, { code: "x".repeat(32) }));
  console.log("8. Ana revoga:", await pedir("POST", `${base}/${invite.id}/revoke`, ana));
  console.log("   Caio tenta o código revogado:", await pedir("POST", "/invites/accept", caio, { code: invite.code }));
  const [, { invite: outro }] = await pedir("POST", base, ana);
  relogio += 24 * 60 * 60 * 1000;
  console.log("9. Depois de 24 h, Caio tenta um convite novo:", await pedir("POST", "/invites/accept", caio, { code: outro.code }));
  console.log("10. Servidores da Bia depois de tudo:", await nomes(bia));
  console.log("11. Sem login:", (await pedir("POST", "/invites/accept", null, { code: outro.code }))[0]);
} finally {
  await app.close();
  rmSync(pasta, { recursive: true, force: true });
  console.log("Banco de teste apagado.");
}
NODE
```

Resultado esperado:

1. `201`, código com `32` caracteres e uma data de validade 24 horas à frente. O código em si não aparece na tela.
2. `[200,{"invites":[{"id":…,"createdAt":…,"expiresAt":…}]}]`: um convite, sem o código.
3. `[ 404, { erro: 'Servidor ou convite não encontrado.' } ]`: quem não é dono não vê nada.
4. `[200,{"server":{… "name":"Morro dos Sapos 🐸" … "isOwner":false}}]`: a Bia entrou e não virou dona.
5. `200`: repetir não dá erro e não duplica.
6. `[ 'Morro dos Sapos 🐸 (dono: false)' ]`.
7. `[ 404, { erro: 'Convite inválido, vencido ou revogado.' } ]`.
8. `[ 204, '(sem corpo)' ]` e, em seguida, a mesma resposta 404 do passo 7.
9. A mesma resposta 404: o convite venceu.
10. `[ 'Morro dos Sapos 🐸 (dono: false)' ]`: a Bia continua no servidor.
11. `401`.

Por último deve aparecer “Banco de teste apagado.”.

## 3. Limpeza

O roteiro apaga apenas a pasta criada por ele. Se for interrompido, confirme que o processo terminou e identifique a pasta pelo caminho mostrado no início. Preserve outras pastas temporárias, que podem pertencer a servidores ainda em uso.

## 4. Falha de gravação

A suíte automática simula uma falha do SQLite ao incluir um membro. A API deve responder 500 sem expor o código e manter só o dono na comunidade. Após remover a falha, repetir a entrada deve funcionar.
