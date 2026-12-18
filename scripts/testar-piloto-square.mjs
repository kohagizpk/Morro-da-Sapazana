import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";

const [endereco, modo] = process.argv.slice(2);
// A variável de ambiente vale primeiro; sem ela, o arquivo criado por
// trocar-segredo-piloto-square.mjs (só o dono lê).
const lerArquivo = () => {
  try {
    return readFileSync(path.join(os.homedir(), ".config", "sapazana", "piloto.key"), "utf8").trim();
  } catch {
    return undefined;
  }
};
const chave = process.env.SAPAZANA_PILOTO ?? lerArquivo();
if (!endereco || !["criar", "conferir", "rede", "carga"].includes(modo) || !/^[0-9a-f]{64}$/.test(chave ?? "")) {
  console.error("Informe a URL do piloto, o modo criar, conferir, rede ou carga e o segredo (variável SAPAZANA_PILOTO ou ~/.config/sapazana/piloto.key).");
  process.exit(1);
}

const base = new URL(endereco);
if (base.username || base.password || base.pathname !== "/" || base.search || base.hash ||
    (base.protocol !== "https:" && !(base.protocol === "http:" && base.hostname === "127.0.0.1"))) {
  throw new Error("Use a origem HTTPS do piloto ou HTTP em 127.0.0.1.");
}
const cabecalho = "x-sapazana-piloto";
const identidade = createHmac("sha256", chave).update(base.origin).digest("hex");
const credenciais = { username: `piloto_${identidade.slice(0, 12)}`, password: identidade };
const comunidade = `Teste Square ${identidade.slice(0, 8)}`;

async function pedir(caminho, { corpo, token, piloto = true, status = 200 } = {}) {
  const resposta = await fetch(new URL(caminho, base), {
    method: corpo === undefined ? "GET" : "POST",
    headers: {
      ...(piloto && { [cabecalho]: chave }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...(corpo !== undefined && { "content-type": "application/json" }),
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(12_000),
    redirect: "error",
  });
  assert.equal(resposta.status, status, `${caminho}: esperado HTTP ${status}, recebido ${resposta.status}`);
  return resposta.json();
}

assert.deepEqual(await pedir("/health", { piloto: false }), { status: "ok" });
await pedir("/auth/me", { piloto: false, status: 404 });

// 1.5b · Como o proxy entrega o IP. Mostra só dados desta conexão.
if (modo === "rede") {
  const rede = await pedir("/piloto/rede");
  console.log(JSON.stringify(rede, null, 2));
  console.log("Copie o valor de \"remoto\" (endereço do proxy) e confira se \"ip\" é o seu IP público.");
  process.exit(0);
}

// 1.5b · Carga leve: 8 logins simultâneos (Argon2id; abaixo do limite de 10
// por IP em 15 min) e 50 leituras simultâneas. Memória e CPU: veja o painel.
if (modo === "carga") {
  const medir = async (tarefa) => {
    const inicio = performance.now();
    await tarefa();
    return performance.now() - inicio;
  };
  const resumo = (tempos) => {
    const ordem = [...tempos].sort((a, b) => a - b);
    const p = (q) => Math.round(ordem[Math.min(ordem.length - 1, Math.floor(q * ordem.length))]);
    return `mediana ${p(0.5)} ms, p95 ${p(0.95)} ms, máximo ${p(1)} ms`;
  };
  const logins = await Promise.all(Array.from({ length: 8 }, () => medir(() => pedir("/auth/login", { corpo: credenciais }))));
  console.log(`8 logins simultâneos: ${resumo(logins)}.`);
  const { accessToken } = await pedir("/auth/login", { corpo: credenciais });
  const leituras = await Promise.all(Array.from({ length: 50 }, () => medir(() => pedir("/servers", { token: accessToken }))));
  console.log(`50 leituras simultâneas de /servers: ${resumo(leituras)}.`);
  console.log("Aguarde 15 minutos antes de repetir: o limite de login por IP é 10 a cada 15 minutos.");
  process.exit(0);
}
if (modo === "criar") await pedir("/auth/register", { corpo: credenciais, status: 201 });
const login = await pedir("/auth/login", { corpo: credenciais });
assert.ok(typeof login.accessToken === "string" && login.accessToken.length > 0, "Login sem token");
const token = login.accessToken;
if (modo === "criar") {
  await pedir("/servers", { token, corpo: { name: comunidade }, status: 201 });
}
const lista = await pedir("/servers", { token });
assert.ok(lista.servers?.some((s) => s.name === comunidade && s.isOwner), "Comunidade fictícia ausente");
console.log("HTTP, Argon2id e leitura do SQLite confirmados.");

const wsUrl = new URL("/ws", base);
wsUrl.protocol = base.protocol === "https:" ? "wss:" : "ws:";
await new Promise((resolver, rejeitar) => {
  const socket = new WebSocket(wsUrl, {
    headers: { [cabecalho]: chave },
    origin: "http://127.0.0.1:1420",
    handshakeTimeout: 10_000,
  });
  const prazo = setTimeout(() => {
    socket.terminate();
    rejeitar(new Error("A conexão não confirmou a autenticação em 12 s."));
  }, 12_000);
  socket.once("open", () => socket.send(JSON.stringify({ type: "auth", token })));
  socket.once("message", (dados) => {
    clearTimeout(prazo);
    socket.close();
    try {
      assert.equal(JSON.parse(dados.toString()).type, "auth.ok");
      resolver();
    } catch (erro) {
      rejeitar(erro);
    }
  });
  socket.once("error", (erro) => {
    clearTimeout(prazo);
    rejeitar(erro);
  });
  socket.once("close", () => {
    clearTimeout(prazo);
    rejeitar(new Error("A conexão fechou antes de confirmar a autenticação."));
  });
});
console.log(`${wsUrl.protocol === "wss:" ? "WSS" : "WS local"} autenticado na primeira mensagem.`);
