// Rode na raiz com node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-2.mjs
// API de teste da 1.3.2: banco temporário, contas fictícias, apagado no Ctrl+C.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "../../apps/server/src/app.ts";

const pasta = mkdtempSync(join(tmpdir(), "sapazana-canais-"));
console.log("Pasta temporária desta execução:", pasta);
let app;
let fechando = false;
async function fechar() {
  if (fechando) return;
  fechando = true;
  await app?.close();
  rmSync(pasta, { recursive: true, force: true });
  console.log("Banco de teste apagado.");
}

try {
  app = await construirApp({ caminhoBanco: join(pasta, "teste.sqlite") });
  // Só inject na instância acima. Nunca enviar pedidos a uma porta já ocupada.
  const pedir = async (url, payload, token, esperado = 201) => {
    const r = await app.inject({
      method: "POST",
      url,
      payload,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (r.statusCode !== esperado) throw Error("Falha ao preparar dados fictícios.");
    return r.json();
  };
  const password = "Senha ficticia 123";
  const entrar = async (username) => (await pedir("/auth/login", { username, password }, null, 200)).accessToken;
  for (const username of ["ana_teste", "bia_teste", "caio_teste"])
    await pedir("/auth/register", { username, password });
  const ana = await entrar("ana_teste");
  const { server: morro } = await pedir("/servers", { name: "Morro dos Sapos 🐸" }, ana);
  await pedir("/servers", { name: "Jogatina" }, ana);
  // Lista longa, nome no limite de 64 pontos de código e emoji composto.
  const nomes = [
    "geral",
    "Geral",
    "👩‍👩‍👧 família",
    "🐸".repeat(64),
    "um-nome-de-canal-bem-comprido-para-conferir-o-corte-na-coluna",
  ];
  for (let n = 1; n <= 20; n++) nomes.push(`sala-${String(n).padStart(2, "0")}`);
  for (const name of nomes) await pedir(`/servers/${morro.id}/channels`, { name }, ana);
  // A Bia entra no Morro como membro, pelo convite.
  const { invite } = await pedir(`/servers/${morro.id}/invites`, {}, ana);
  await pedir("/invites/accept", { code: invite.code }, await entrar("bia_teste"), 200);
  await app.listen({ host: "127.0.0.1", port: 3000 });
  process.once("SIGINT", fechar);
  process.once("SIGTERM", fechar);
  console.log("API de teste pronta. Use Ctrl+C para apagar o banco no fim.");
} catch (erro) {
  console.error(erro.code === "EADDRINUSE" ? "Porta 3000 ocupada. Não comece o teste." : "Falha ao iniciar o teste.");
  process.exitCode = 1;
  await fechar();
}
