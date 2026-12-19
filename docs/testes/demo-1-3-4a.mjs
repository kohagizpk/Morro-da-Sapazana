// Rode na raiz com node --conditions=sapazana-fonte docs/testes/demo-1-3-4a.mjs
// Demonstração da 1.3.4a: avisos por WebSocket. Banco temporário, contas
// fictícias, servidor em 127.0.0.1 numa porta sorteada (nunca a 3000). Prazos
// curtos só aqui. Apaga a pasta temporária no fim, mesmo se algo falhar.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { construirApp } from "../../apps/server/src/app.ts";
import { criarEncerramento } from "../../apps/server/src/encerramento.ts";

const ORIGEM = "tauri://localhost";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Processo filho: servidor que encerra com SIGTERM, como o server.ts.
if (process.argv[2] === "--filho") {
  const app = await construirApp({ caminhoBanco: join(process.argv[3], "filho.sqlite") });
  const encerrar = criarEncerramento(app, (codigo) => process.exit(codigo));
  process.on("SIGTERM", () => void encerrar(0));
  await app.listen({ host: "127.0.0.1", port: 0 });
  console.log(app.server.address().port);
} else {
  await demonstrar();
}

// Cliente com o WebSocket nativo do Node. Guarda o que chega.
function conectar(url, origem = ORIGEM) {
  const ws = new WebSocket(url, { headers: { Origin: origem } });
  const c = { ws, eventos: [], aberto: null, fim: null };
  c.aberto = new Promise((r) => {
    ws.addEventListener("open", () => r(true));
    ws.addEventListener("error", () => r(false));
  });
  c.fim = new Promise((r) => ws.addEventListener("close", (e) => r(e.code)));
  ws.addEventListener("message", (m) => c.eventos.push(JSON.parse(String(m.data))));
  c.enviar = (comando) => ws.send(JSON.stringify(comando));
  // Espera um evento por até 2 s.
  c.proximo = async () => {
    for (let i = 0; i < 40 && c.eventos.length === 0; i++) await espera(50);
    return c.eventos.shift() ?? null;
  };
  c.fechou = (ms = 3000) => Promise.race([c.fim, espera(ms).then(() => "não fechou")]);
  return c;
}

async function demonstrar() {
  const pasta = mkdtempSync(join(tmpdir(), "sapazana-tempo-real-"));
  const caminhoBanco = join(pasta, "teste.sqlite");
  const password = "Senha ficticia 123";
  const clientes = [];
  let app;
  let filho;
  const passo = (texto, ok) => {
    console.log(`${ok ? "OK    " : "FALHOU"} ${texto}`);
    if (!ok) process.exitCode = 1;
  };

  try {
    app = await construirApp({
      caminhoBanco,
      tempoReal: { intervaloPingMs: 500, filaMaximaBytes: 1024 },
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const porta = app.server.address().port;
    const url = `ws://127.0.0.1:${porta}/ws`;
    console.log(`Servidor de demonstração em 127.0.0.1:${porta} (porta sorteada).\n`);

    const pedir = async (metodo, caminho, token, payload) => {
      const r = await app.inject({
        method: metodo,
        url: caminho,
        payload,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      return { status: r.statusCode, corpo: r.body ? r.json() : null };
    };
    const contas = {};
    for (const nome of ["ana", "bia", "caio"]) {
      await pedir("POST", "/auth/register", null, { username: `${nome}_teste`, password });
      const login = (await pedir("POST", "/auth/login", null, { username: `${nome}_teste`, password })).corpo;
      contas[nome] = { token: login.accessToken, id: login.user.id };
    }
    const { ana, bia, caio } = contas;
    const S = (await pedir("POST", "/servers", ana.token, { name: "Morro dos Sapos 🐸" })).corpo.server.id;
    const geral = (await pedir("POST", `/servers/${S}/channels`, ana.token, { name: "geral" })).corpo.channel.id;
    const avisos = (await pedir("POST", `/servers/${S}/channels`, ana.token, { name: "avisos" })).corpo.channel.id;
    const { code } = (await pedir("POST", `/servers/${S}/invites`, ana.token, {})).corpo.invite;
    await pedir("POST", "/invites/accept", bia.token, { code });
    const enviar = (conta, canal, text, clientMessageId = randomUUID()) =>
      pedir("POST", `/servers/${S}/channels/${canal}/messages`, conta.token, { text, clientMessageId });
    const nova = async (origem) => {
      const c = conectar(url, origem);
      clientes.push(c);
      await c.aberto;
      return c;
    };
    const entrar = async (c, conta) => {
      c.enviar({ type: "auth", token: conta.token });
      return (await c.proximo())?.type === "auth.ok";
    };
    const inscrever = async (c, canal) => {
      c.enviar({ type: "subscribe", serverId: S, channelId: canal });
      return (await c.proximo())?.type;
    };

    console.log("── Origem e autenticação");
    const estranha = conectar(url, "http://localhost:1420");
    passo("Origem fora da lista (localhost:1420) é recusada no upgrade", !(await estranha.aberto));
    const comToken = conectar(`${url}?token=${ana.token.slice(0, 8)}`);
    passo("/ws com parâmetros na URL é recusado", !(await comToken.aberto));
    const apressada = await nova();
    apressada.enviar({ type: "subscribe", serverId: S, channelId: geral });
    passo(
      `Comando antes do auth fecha com 1008 (recebeu ${await apressada.fechou()})`,
      (await apressada.fechou()) === 1008,
    );

    console.log("\n── Ana envia, Bia recebe o aviso, Caio nada");
    const daBia = await nova();
    const daAna = await nova("http://127.0.0.1:1420");
    const doCaio = await nova();
    passo(
      "Bia, Ana (segunda janela) e Caio autenticam",
      (await entrar(daBia, bia)) && (await entrar(daAna, ana)) && (await entrar(doCaio, caio)),
    );
    passo("Bia se inscreve em #geral", (await inscrever(daBia, geral)) === "subscribe.ok");
    passo("A outra janela da Ana se inscreve em #geral", (await inscrever(daAna, geral)) === "subscribe.ok");
    passo(
      "Caio tenta #geral e recebe not-found (sem saber se existe)",
      (await inscrever(doCaio, geral)) === "subscribe.error",
    );

    const idEnvio = randomUUID();
    const enviada = await enviar(ana, geral, "Oi, Bia! 🐸", idEnvio);
    const avisoBia = await daBia.proximo();
    const avisoAna = await daAna.proximo();
    passo(
      `Ana envia (${enviada.status}) e Bia recebe: ${JSON.stringify(avisoBia)}`,
      enviada.status === 201 && avisoBia?.messageId === enviada.corpo.message.id,
    );
    passo(
      "O aviso não traz texto, autor nem token",
      avisoBia && !("text" in avisoBia) && !("author" in avisoBia) && !JSON.stringify(avisoBia).includes(ana.token),
    );
    passo("A outra janela da Ana também recebe", avisoAna?.messageId === enviada.corpo.message.id);
    const lido = await pedir("GET", `/servers/${S}/channels/${geral}/messages`, bia.token);
    passo(
      `Bia lê pelo GET: "${lido.corpo.messages.at(-1).text}"`,
      lido.corpo.messages.at(-1).id === avisoBia?.messageId,
    );
    const repetida = await enviar(ana, geral, "Oi, Bia! 🐸", idEnvio);
    await espera(200);
    passo(
      `Reenvio idempotente (${repetida.status}) não gera aviso`,
      repetida.status === 200 && daBia.eventos.length === 0,
    );
    passo("Caio não recebeu nada", doCaio.eventos.length === 0);

    console.log("\n── Dois canais: troca e cancelamento");
    passo("Bia troca para #avisos", (await inscrever(daBia, avisos)) === "subscribe.ok");
    await enviar(ana, geral, "no geral");
    const emAvisos = await enviar(ana, avisos, "em avisos");
    const recebido = await daBia.proximo();
    passo(
      "Depois da troca, Bia só recebe de #avisos",
      recebido?.messageId === emAvisos.corpo.message.id && daBia.eventos.length === 0,
    );
    daBia.enviar({ type: "unsubscribe" });
    passo("Bia cancela a inscrição", (await daBia.proximo())?.type === "unsubscribe.ok");
    await enviar(ana, avisos, "depois de cancelar");
    await espera(200);
    passo("Depois de cancelar, nada chega", daBia.eventos.length === 0);

    console.log("\n── Vínculo removido com a conexão aberta");
    await inscrever(daBia, geral);
    const banco = new DatabaseSync(caminhoBanco);
    try {
      banco.prepare("DELETE FROM server_members WHERE user_id = ?").run(bia.id);
      await enviar(ana, geral, "a Bia saiu");
      passo("Bia recebe subscription.ended, sem o aviso", (await daBia.proximo())?.type === "subscription.ended");
      banco.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(S, bia.id);

      console.log("\n── Erro de banco");
      const instavel = await nova();
      await entrar(instavel, bia);
      const errosOriginais = console.error;
      const registros = [];
      console.error = (texto) => registros.push(String(texto));
      banco.exec("ALTER TABLE server_members RENAME TO membros_fora");
      instavel.enviar({ type: "subscribe", serverId: S, channelId: geral });
      const codigoErro = await instavel.fechou();
      banco.exec("ALTER TABLE membros_fora RENAME TO server_members");
      console.error = errosOriginais;
      passo(`A falha no banco derruba só essa conexão (${codigoErro})`, codigoErro === 1006);
      passo(
        `O terminal mostra só o tipo do erro: "${registros[0]}"`,
        registros.length > 0 && !registros.join().includes("server_members"),
      );
      passo("O POST continua funcionando", (await enviar(ana, geral, "segue")).status === 201);
    } finally {
      banco.close();
    }

    console.log("\n── Cliente lento e falha de entrega");
    const lento = await nova();
    const quebrado = await nova();
    const normal = await nova();
    for (const c of [lento, quebrado, normal]) {
      await entrar(c, ana);
      await inscrever(c, geral);
    }
    const [doLento, doQuebrado] = [...app.websocketServer.clients].slice(-3);
    // Simulações: a fila do lento parece cheia; o envio do outro falha.
    Object.defineProperty(doLento, "bufferedAmount", { value: 5000 });
    doQuebrado.send = () => {
      throw new Error("falha simulada");
    };
    daAna.ws.close(); // a outra janela da Ana sai: não precisa mais dela
    const paraTodos = await enviar(ana, geral, "para todos");
    passo(`O POST responde ${paraTodos.status} mesmo com entregas falhando`, paraTodos.status === 201);
    passo("O cliente normal recebe o aviso", (await normal.proximo())?.type === "message.created");
    passo("O cliente lento é fechado com 4008", (await lento.fechou()) === 4008);
    passo("A conexão com falha de entrega é cortada", (await quebrado.fechou()) === 1006);

    console.log("\n── Ping sem pong (intervalo de 0,5 s só nesta demonstração)");
    const mudo = await nova();
    await entrar(mudo, bia);
    const [doMudo] = [...app.websocketServer.clients].slice(-1);
    doMudo.ping = () => {}; // simula a rede caída: o pong nunca volta
    passo("Sem pong, o servidor corta a conexão", (await mudo.fechou(3000)) === 1006);
    passo("Quem responde ao ping continua conectado", normal.ws.readyState === WebSocket.OPEN);

    console.log("\n── Prazo do token sem tráfego");
    // Token emitido há 898 s: restam cerca de 2 s dos 15 minutos.
    const quaseVencido = app.jwt.sign({ sub: bia.id, iat: Math.floor(Date.now() / 1000) - 898 });
    const ociosa = await nova();
    ociosa.enviar({ type: "auth", token: quaseVencido });
    await ociosa.proximo();
    const inicio = Date.now();
    const codigoPrazo = await ociosa.fechou(5000);
    passo(
      `A conexão ociosa fecha com 4003 quando o prazo acaba (${((Date.now() - inicio) / 1000).toFixed(1)} s)`,
      codigoPrazo === 4003,
    );

    console.log("\n── Encerramento limpo");
    const abertos = app.websocketServer.clients.size;
    const ultimas = [normal, doCaio, daBia].map((c) => c.fechou());
    await app.close();
    const codigos = await Promise.all(ultimas);
    passo(
      `app.close() fecha as ${abertos} conexões abertas com 1001`,
      codigos.every((c) => c === 1001),
    );
    app = undefined;

    filho = spawn(process.execPath, ["--conditions=sapazana-fonte", fileURLToPath(import.meta.url), "--filho", pasta], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    const portaFilho = await new Promise((r) => filho.stdout.once("data", (d) => r(Number(String(d).trim()))));
    const doFilho = conectar(`ws://127.0.0.1:${portaFilho}/ws`);
    await doFilho.aberto;
    const saida = new Promise((r) => filho.once("exit", (codigo) => r(codigo)));
    filho.kill("SIGTERM");
    passo(
      `SIGTERM: o socket recebe ${await doFilho.fechou()} e o processo sai com ${await Promise.race([saida, espera(5000).then(() => "nada")])}`,
      (await doFilho.fechou()) === 1001 && (await saida) === 0,
    );
    filho = undefined;
  } finally {
    for (const c of clientes) c.ws.readyState <= 1 && c.ws.close();
    filho?.kill("SIGKILL");
    await app?.close();
    rmSync(pasta, { recursive: true, force: true });
    console.log("\nBanco de teste apagado.");
  }
}
