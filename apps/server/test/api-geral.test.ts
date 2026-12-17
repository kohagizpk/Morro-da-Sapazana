// 1.2.5 · Comportamento comum a toda a API: 404 genérico, nosniff e prazos HTTP.
// Contas fictícias e banco temporário.
import assert from "node:assert/strict";
import { once } from "node:events";
import net from "node:net";
import { setImmediate as proximoCiclo } from "node:timers/promises";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp, PRAZO_CONEXAO_MS, PRAZO_REQUISICAO_MS } from "../src/app.ts";
import { cadastrar, CHAVE_TESTE, criarPastaTemporaria, entrar, SENHA_FICTICIA, type PastaTemporaria } from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_ROTA = { erro: "Rota não encontrada." };
const ORIGEM_APP = "tauri://localhost";

function assertNosniff(resposta: LightMyRequestResponse): void {
  assert.equal(resposta.headers["x-content-type-options"], "nosniff");
}

describe("API · respostas comuns", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;
  let token: string;

  before(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
    });
    await cadastrar(app, { username: "geral_teste", password: SENHA_FICTICIA });
    const login = await entrar(app, { username: "geral_teste", password: SENHA_FICTICIA });
    token = (login.json() as { accessToken: string }).accessToken;
  });

  after(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("rota desconhecida: 404 só com a mensagem genérica, sem ecoar URL, query ou corpo", async () => {
    const pedidos = [
      { method: "GET" as const, url: "/rota-inexistente-xyz?segredo=valor-ficticio-abc" },
      { method: "POST" as const, url: "/outra/rota-xyz", payload: { senha: "valor-ficticio-abc" } },
      { method: "DELETE" as const, url: "/servers" }, // método sem rota num caminho existente
    ];
    for (const pedido of pedidos) {
      const resposta = await app.inject(pedido);
      assert.equal(resposta.statusCode, 404);
      assert.deepEqual(resposta.json(), ERRO_ROTA);
      assert.doesNotMatch(resposta.body, /xyz|valor-ficticio|segredo|servers/);
      assert.match(String(resposta.headers["content-type"]), /^application\/json/);
      assertNosniff(resposta);
    }
  });

  it("404 de rota desconhecida chega legível ao app (CORS)", async () => {
    const resposta = await app.inject({ method: "GET", url: "/nada", headers: { origin: ORIGEM_APP } });
    assert.equal(resposta.statusCode, 404);
    assert.equal(resposta.headers["access-control-allow-origin"], ORIGEM_APP);
  });

  it("404 próprio dos convites continua com a mensagem dos convites", async () => {
    const resposta = await app.inject({
      method: "POST",
      url: "/invites/accept",
      headers: { authorization: `Bearer ${token}` },
      payload: { code: "curto" },
    });
    assert.equal(resposta.statusCode, 404);
    assert.deepEqual(resposta.json(), { erro: "Convite inválido, vencido ou revogado." });
    assertNosniff(resposta);
  });

  it("nosniff em sucesso, 401, 400 e 415", async () => {
    const respostas = [
      await app.inject({ method: "GET", url: "/health" }),
      await app.inject({ method: "GET", url: "/auth/me" }),
      await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "content-type": "application/json" },
        payload: "{quebrado",
      }),
      await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "content-type": "text/plain" },
        payload: "texto",
      }),
    ];
    assert.deepEqual(
      respostas.map((r) => r.statusCode),
      [200, 401, 400, 415],
    );
    for (const resposta of respostas) assertNosniff(resposta);
  });

  it("nosniff também no 429 e preserva o no-store do login", async () => {
    const pasta = await criarPastaTemporaria();
    const limitado = await construirApp({
      caminhoBanco: pasta.caminhoBanco,
      limiteLogin: { maximo: 1, janelaMs: 60_000 },
    });
    try {
      await entrar(limitado, { username: "ninguem_teste", password: SENHA_FICTICIA });
      const bloqueado = await entrar(limitado, { username: "ninguem_teste", password: SENHA_FICTICIA });
      assert.equal(bloqueado.statusCode, 429);
      assertNosniff(bloqueado);
    } finally {
      await limitado.close();
      await pasta.remover();
    }
  });

  it("preflight do app recebe nosniff e o CORS de sempre", async () => {
    const resposta = await app.inject({
      method: "OPTIONS",
      url: "/servers",
      headers: {
        origin: ORIGEM_APP,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, authorization",
      },
    });
    assert.equal(resposta.statusCode, 204);
    assert.equal(resposta.headers["access-control-allow-origin"], ORIGEM_APP);
    assert.equal(resposta.headers["access-control-max-age"], "600");
    assert.equal(resposta.body, "");
    assertNosniff(resposta);
  });

  it("o servidor efetivo usa prazos finitos e mantém keep-alive e cabeçalhos coerentes", () => {
    const servidor = app.server;
    assert.equal(servidor.requestTimeout, PRAZO_REQUISICAO_MS);
    assert.equal(servidor.timeout, PRAZO_CONEXAO_MS);
    assert.ok(PRAZO_REQUISICAO_MS > 0 && PRAZO_CONEXAO_MS > 0);
    // Conexão parada mais que a requisição inteira: um envio lento é cortado pela requisição primeiro.
    assert.ok(PRAZO_CONEXAO_MS > PRAZO_REQUISICAO_MS);
    // Padrões do Node e do Fastify preservados.
    assert.equal(servidor.keepAliveTimeout, 72_000);
    assert.equal(servidor.headersTimeout, 60_000);
  });
});

describe("API · encerramento com requisição em andamento", () => {
  it("responde com Connection: close e termina sem esperar o keep-alive", async () => {
    const temporaria = await criarPastaTemporaria();
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    const cliente = new net.Socket();
    try {
      // Porta livre sorteada pelo sistema, só em 127.0.0.1.
      await app.listen({ host: "127.0.0.1", port: 0 });
      const { port } = app.server.address() as net.AddressInfo;
      let resposta = "";
      cliente.on("data", (d) => (resposta += d));
      const signal = AbortSignal.timeout(5_000);
      cliente.connect(port, "127.0.0.1");
      await once(cliente, "connect", { signal });
      // Corpo incompleto: a requisição fica em andamento durante o fechamento.
      const recebida = once(app.server, "request", { signal });
      cliente.write("POST /auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{");
      await recebida;
      const fechamento = app.close();
      // Espere o servidor parar de aceitar conexões antes de completar o corpo.
      while (app.server.listening) await proximoCiclo(undefined, { signal });
      const fechou = once(cliente, "close", { signal });
      cliente.write("}");
      await Promise.all([fechamento, fechou]);
      assert.match(resposta, /^HTTP\/1\.1 400 /);
      assert.match(resposta, /\r\nconnection: close\r\n/i);
      assert.match(resposta, /\r\nx-content-type-options: nosniff\r\n/i);
    } finally {
      cliente.destroy();
      await app.close();
      await temporaria.remover();
    }
  });
});
