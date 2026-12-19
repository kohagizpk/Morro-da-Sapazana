// Rode na raiz com node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-3b.mjs
// API de teste da 1.3.3b: banco temporário, contas e conversas fictícias,
// apagado no Ctrl+C. Nunca abre o banco pessoal.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "../../apps/server/src/app.ts";

const PORTA = 3000;

// Confere a porta antes de criar qualquer coisa.
const livre = await new Promise((resolver) => {
  const teste = createServer();
  teste.once("error", () => resolver(false));
  teste.listen(PORTA, "127.0.0.1", () => teste.close(() => resolver(true)));
});
if (!livre) {
  console.error("Porta 3000 ocupada. Feche o servidor habitual e não comece o teste.");
  process.exit(1);
}

const pasta = mkdtempSync(join(tmpdir(), "sapazana-conversa-"));
const caminhoBanco = join(pasta, "teste.sqlite");
console.log("Pasta temporária desta execução:", pasta);
let app;
let fechando = false;
let terminal;
async function fechar() {
  if (fechando) return;
  fechando = true;
  terminal?.close();
  await app?.close();
  rmSync(pasta, { recursive: true, force: true });
  console.log("Banco de teste apagado.");
}

try {
  // 1) Preparação com limite de envio maior, só por inject (sem porta aberta).
  app = await construirApp({ caminhoBanco, limiteEnvioMensagens: { maximo: 1000, janelaMs: 60_000 } });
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
  const bia = await entrar("bia_teste");
  const { server: morro } = await pedir("/servers", { name: "Morro dos Sapos 🐸" }, ana);
  await pedir("/servers", { name: "Jogatina" }, ana);
  const canais = {};
  for (const name of ["geral", "historico", "testes-de-texto"]) {
    canais[name] = (await pedir(`/servers/${morro.id}/channels`, { name }, ana)).channel.id;
  }
  const { invite } = await pedir(`/servers/${morro.id}/invites`, {}, ana);
  await pedir("/invites/accept", { code: invite.code }, bia, 200);
  const escrever = (token, canal, text) =>
    pedir(`/servers/${morro.id}/channels/${canal}/messages`, { text, clientMessageId: crypto.randomUUID() }, token);
  // 65 mensagens alternadas: três páginas (30, 30 e 5).
  for (let n = 1; n <= 65; n++) {
    await escrever(n % 2 ? ana : bia, canais.historico, `Mensagem fictícia ${String(n).padStart(2, "0")} de 65`);
  }
  const exemplos = [
    "Linha 1\nLinha 2\n\n    quatro espaços no começo",
    "<b>isto não fica em negrito</b> <img src=x> **nem isto** https://exemplo.invalid",
    `palavra-comprida-${"sapo".repeat(60)}`,
    "família 👩‍👩‍👧 e sapos 🐸🐸🐸",
  ];
  for (const text of exemplos) await escrever(ana, canais["testes-de-texto"], text);
  await app.close();

  // 2) Mesmo banco, limites normais, e só então a porta é aberta.
  app = await construirApp({ caminhoBanco });
  // Apenas no roteiro 1.3.5. Nada de rotas extras ou acesso a outros processos.
  if (process.argv.includes("--quedas")) {
    const conexoes = new Map();
    let sequencia = 0;
    app.websocketServer.on("connection", (socket) => {
      const numero = ++sequencia;
      conexoes.set(numero, socket);
      socket.once("close", () => conexoes.delete(numero));
      console.log(`Conexão ${numero} aberta. Para interromper só ela, digite cair ${numero} e aperte Enter.`);
    });
    terminal = createInterface({ input: process.stdin });
    terminal.on("line", (linha) => {
      const numero = /^cair ([1-9][0-9]*)$/.exec(linha.trim())?.[1];
      const socket = conexoes.get(Number(numero));
      if (socket) socket.terminate();
      else console.log("Escolha uma conexão aberta. Exemplo de comando válido: cair 2");
    });
    terminal.on("SIGINT", fechar);
  }
  await app.listen({ host: "127.0.0.1", port: PORTA });
  process.once("SIGINT", fechar);
  process.once("SIGTERM", fechar);
  console.log("API de teste pronta. Use Ctrl+C para apagar o banco no fim.");
} catch (erro) {
  console.error(erro.code === "EADDRINUSE" ? "Porta 3000 ocupada. Não comece o teste." : "Falha ao iniciar o teste.");
  process.exitCode = 1;
  await fechar();
}
