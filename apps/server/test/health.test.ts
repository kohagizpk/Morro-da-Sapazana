import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { construirApp } from "../src/app.ts";
import { criarPastaTemporaria, type PastaTemporaria } from "./ajudantes.ts";

describe("GET /health", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  before(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
  });

  after(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("continua respondendo 200 com {status: ok}", async () => {
    const resposta = await app.inject({ method: "GET", url: "/health" });
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.json(), { status: "ok" });
  });
});
