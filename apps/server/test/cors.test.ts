import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import { ORIGENS_DO_APP } from "../src/cors.ts";
import { CHAVE_TESTE, criarPastaTemporaria, SENHA_FICTICIA, type PastaTemporaria } from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };

// Origens que NÃO podem ser aceitas: site externo, "null" (arquivo local ou
// iframe isolado), variações de porta, esquema, caixa e sufixo de domínio.
const ORIGENS_RECUSADAS = [
  "https://exemplo.com",
  "null",
  "http://127.0.0.1:1421",
  "http://localhost:1420",
  "https://127.0.0.1:1420",
  "https://tauri.localhost",
  "http://tauri.localhost.exemplo.com",
  "http://exemplo.tauri.localhost",
  "TAURI://LOCALHOST",
  "tauri://localhost.exemplo.com",
];

function postJson(
  app: FastifyInstance,
  url: string,
  corpo: unknown,
  origem?: string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url,
    payload: corpo as Record<string, unknown>,
    headers: origem === undefined ? {} : { origin: origem },
  });
}

// O que o navegador pergunta antes de um POST com JSON.
function preflight(app: FastifyInstance, url: string, origem: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "OPTIONS",
    url,
    headers: {
      origin: origem,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
}

function assertSemCors(resposta: LightMyRequestResponse): void {
  assert.equal(resposta.headers["access-control-allow-origin"], undefined);
  assert.equal(resposta.headers["access-control-allow-credentials"], undefined);
}

describe("CORS", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("aceita exatamente as três origens do app", () => {
    assert.deepEqual([...ORIGENS_DO_APP], ["http://127.0.0.1:1420", "tauri://localhost", "http://tauri.localhost"]);
  });

  for (const origem of ORIGENS_DO_APP) {
    it(`preflight de ${origem}: libera só POST com Content-Type, sem cookies`, async () => {
      for (const url of ["/auth/register", "/auth/login"]) {
        const resposta = await preflight(app, url, origem);
        assert.equal(resposta.statusCode, 204);
        assert.equal(resposta.headers["access-control-allow-origin"], origem);
        assert.equal(resposta.headers["access-control-allow-methods"], "POST");
        assert.equal(resposta.headers["access-control-allow-headers"], "Content-Type");
        assert.equal(resposta.headers["access-control-allow-credentials"], undefined);
        assert.match(String(resposta.headers.vary), /origin/i);
      }
    });

    it(`POST de ${origem}: resposta legível e Retry-After exposto`, async () => {
      const cadastro = await postJson(app, "/auth/register", { username: "cors_ok", password: SENHA_FICTICIA }, origem);
      assert.equal(cadastro.statusCode, 201);
      assert.equal(cadastro.headers["access-control-allow-origin"], origem);
      assert.equal(cadastro.headers["access-control-expose-headers"], "Retry-After");
      assert.equal(cadastro.headers["access-control-allow-credentials"], undefined);

      const login = await postJson(app, "/auth/login", { username: "cors_ok", password: SENHA_FICTICIA }, origem);
      assert.equal(login.statusCode, 200);
      assert.equal(login.headers["access-control-allow-origin"], origem);
    });
  }

  it("recusa site externo, null, sufixos e variações (sem cabeçalhos CORS)", async () => {
    for (const origem of ORIGENS_RECUSADAS) {
      const previa = await preflight(app, "/auth/login", origem);
      assertSemCors(previa);
      const post = await postJson(app, "/auth/login", { username: "ninguem", password: "x" }, origem);
      assertSemCors(post);
    }
  });

  it("clientes locais sem Origin continuam funcionando, sem cabeçalhos CORS", async () => {
    const saude = await app.inject({ method: "GET", url: "/health" });
    assert.equal(saude.statusCode, 200);
    assert.deepEqual(saude.json(), { status: "ok" });
    assertSemCors(saude);

    const cadastro = await postJson(app, "/auth/register", { username: "sem_origem", password: SENHA_FICTICIA });
    assert.equal(cadastro.statusCode, 201);
    assertSemCors(cadastro);
  });

  it("erros 400, 401, 409, 413 e 415 também chegam com CORS para o app", async () => {
    const origem = "tauri://localhost";
    await postJson(app, "/auth/register", { username: "repetido", password: SENHA_FICTICIA }, origem);

    const casos: [number, LightMyRequestResponse][] = [
      [400, await postJson(app, "/auth/register", { username: "x", password: SENHA_FICTICIA }, origem)],
      [401, await postJson(app, "/auth/login", { username: "repetido", password: "errada" }, origem)],
      [409, await postJson(app, "/auth/register", { username: "repetido", password: SENHA_FICTICIA }, origem)],
      [
        413,
        await app.inject({
          method: "POST",
          url: "/auth/login",
          headers: { origin: origem, "content-type": "application/json" },
          payload: JSON.stringify({ username: "a", password: "x".repeat(10_000) }),
        }),
      ],
      [
        415,
        await app.inject({
          method: "POST",
          url: "/auth/login",
          headers: { origin: origem, "content-type": "text/plain" },
          payload: "oi",
        }),
      ],
    ];
    for (const [status, resposta] of casos) {
      assert.equal(resposta.statusCode, status);
      assert.equal(resposta.headers["access-control-allow-origin"], origem, `status ${status}`);
    }
  });
});

describe("CORS e limite de tentativas", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: { maximo: 2, janelaMs: 60_000 },
      limiteLogin: { maximo: 2, janelaMs: 60_000 },
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("o preflight não gasta tentativas de login nem de cadastro", async () => {
    const origem = "http://127.0.0.1:1420";
    for (let i = 0; i < 10; i++) {
      assert.equal((await preflight(app, "/auth/login", origem)).statusCode, 204);
      assert.equal((await preflight(app, "/auth/register", origem)).statusCode, 204);
    }
    // As 2 tentativas de cada rota continuam disponíveis.
    for (let i = 0; i < 2; i++) {
      assert.equal((await postJson(app, "/auth/login", { username: "ninguem", password: "x" }, origem)).statusCode, 401);
    }
    assert.equal(
      (await postJson(app, "/auth/register", { username: "conta_um", password: SENHA_FICTICIA }, origem)).statusCode,
      201,
    );
  });

  it("o 429 chega com CORS e Retry-After legível, e um limite não afeta o outro", async () => {
    const origem = "tauri://localhost";
    await postJson(app, "/auth/login", { username: "ninguem", password: "x" }, origem);
    await postJson(app, "/auth/login", { username: "ninguem", password: "x" }, origem);
    const bloqueada = await postJson(app, "/auth/login", { username: "ninguem", password: "x" }, origem);

    assert.equal(bloqueada.statusCode, 429);
    assert.equal(bloqueada.headers["access-control-allow-origin"], origem);
    assert.equal(bloqueada.headers["access-control-expose-headers"], "Retry-After");
    assert.match(String(bloqueada.headers["retry-after"]), /^\d+$/);
    assert.ok(Number(bloqueada.headers["retry-after"]) > 0);

    // O cadastro tem contador próprio e continua disponível.
    const cadastro = await postJson(app, "/auth/register", { username: "outra_conta", password: SENHA_FICTICIA }, origem);
    assert.equal(cadastro.statusCode, 201);
  });
});
