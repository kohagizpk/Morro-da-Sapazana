// Rode na raiz com node --conditions=sapazana-fonte docs/testes/servidor-teste-1-2-4.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "../../apps/server/src/app.ts";

const pasta = mkdtempSync(join(tmpdir(), "sapazana-convites-"));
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
  const pedir = async (url, payload, token) => {
    const r = await app.inject({ method: "POST", url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (r.statusCode !== (url === "/auth/login" ? 200 : 201)) throw Error("Falha ao preparar dados fictícios.");
    return r.json();
  };
  const password = "Senha ficticia 123";
  for (const username of ["ana_teste", "bia_teste", "caio_teste"]) await pedir("/auth/register", { username, password });
  const { accessToken } = await pedir("/auth/login", { username: "ana_teste", password });
  for (const name of ["Morro dos Sapos 🐸", "Jogatina", "Morro dos Sapos 🐸"]) await pedir("/servers", { name }, accessToken);
  await app.listen({ host: "127.0.0.1", port: 3000 });
  process.once("SIGINT", fechar);
  process.once("SIGTERM", fechar);
  console.log("API de teste pronta. Use Ctrl+C para apagar o banco no fim.");
} catch (erro) {
  console.error(erro.code === "EADDRINUSE" ? "Porta 3000 ocupada. Não comece o teste." : "Falha ao iniciar o teste.");
  process.exitCode = 1;
  await fechar();
}
