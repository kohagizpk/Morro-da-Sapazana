// Rode na raiz com node --conditions=sapazana-fonte docs/testes/demo-1-3-3a.mjs
// Demonstração da 1.3.3a: banco temporário, contas fictícias, sem abrir porta
// (só app.inject). Apaga a pasta temporária no fim, mesmo se algo falhar.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "../../apps/server/src/app.ts";

const pasta = mkdtempSync(join(tmpdir(), "sapazana-mensagens-"));
const caminhoBanco = join(pasta, "teste.sqlite");
const password = "Senha ficticia 123";
let app;

async function pedir(metodo, url, token, payload) {
  const r = await app.inject({
    method: metodo,
    url,
    payload,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
}
const entrar = async (username) => (await pedir("POST", "/auth/login", null, { username, password })).corpo.accessToken;
const passo = (texto, ok) => {
  console.log(`${ok ? "OK  " : "FALHOU"} ${texto}`);
  if (!ok) process.exitCode = 1;
};

try {
  app = await construirApp({ caminhoBanco });
  for (const username of ["ana_teste", "bia_teste", "caio_teste"])
    await pedir("POST", "/auth/register", null, { username, password });
  const ana = await entrar("ana_teste");
  const bia = await entrar("bia_teste");
  const caio = await entrar("caio_teste");
  const servidor = (await pedir("POST", "/servers", ana, { name: "Morro dos Sapos 🐸" })).corpo.server.id;
  const canal = (await pedir("POST", `/servers/${servidor}/channels`, ana, { name: "geral" })).corpo.channel.id;
  const { code } = (await pedir("POST", `/servers/${servidor}/invites`, ana, {})).corpo.invite;
  await pedir("POST", "/invites/accept", bia, { code });
  const mensagens = `/servers/${servidor}/channels/${canal}/messages`;

  const envio = { text: "Oi, Morro! 🐸\nPrimeira mensagem.", clientMessageId: randomUUID() };
  const enviada = await pedir("POST", mensagens, ana, envio);
  passo(`Ana envia uma mensagem: ${enviada.status} (esperado 201)`, enviada.status === 201);
  const repetida = await pedir("POST", mensagens, ana, envio);
  passo(
    `Ana reenvia a mesma (rede instável): ${repetida.status} (esperado 200, sem duplicar)`,
    repetida.status === 200,
  );
  const daBia = await pedir("GET", mensagens, bia);
  passo(
    `Bia lê como membro: ${daBia.status}, ${daBia.corpo.messages.length} mensagem (esperado 200, 1)`,
    daBia.status === 200 && daBia.corpo.messages.length === 1,
  );
  console.log(`     De @${daBia.corpo.messages[0].author.username}: ${JSON.stringify(daBia.corpo.messages[0].text)}`);
  const doCaio = await pedir("GET", mensagens, caio);
  passo(`Caio, que não participa, tenta ler: ${doCaio.status} (esperado 404)`, doCaio.status === 404);

  console.log("     Reiniciando a API (os tokens antigos deixam de valer)...");
  await app.close();
  app = await construirApp({ caminhoBanco });
  const antigo = await pedir("GET", mensagens, bia);
  passo(`Token antigo da Bia depois do reinício: ${antigo.status} (esperado 401)`, antigo.status === 401);
  const depois = await pedir("GET", mensagens, await entrar("bia_teste"));
  passo(
    `Bia entra de novo e lê: ${depois.status}, ${depois.corpo.messages.length} mensagem (esperado 200, 1)`,
    depois.status === 200 && depois.corpo.messages.length === 1,
  );
} catch {
  console.error("Falha ao rodar a demonstração.");
  process.exitCode = 1;
} finally {
  await app?.close();
  rmSync(pasta, { recursive: true, force: true });
  console.log("Banco de teste apagado.");
}
