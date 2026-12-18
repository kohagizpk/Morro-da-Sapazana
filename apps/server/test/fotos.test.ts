import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { construirApp } from "../src/app.ts";
import { LIMITE_CORPO_FOTO } from "../src/fotos.ts";
import { LIMITE_BYTES_IMAGEM } from "../src/imagens.ts";
import { cadastrar, CHAVE_TESTE, criarPastaTemporaria, entrar, SENHA_FICTICIA, type PastaTemporaria } from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };

const jpeg = (largura = 800, altura = 600) =>
  sharp({ create: { width: largura, height: altura, channels: 3, background: { r: 30, g: 160, b: 90 } } }).jpeg().toBuffer();

describe("1.6a.2 · fotos de perfil e banner", () => {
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

  async function conta(nome = "sapo_foto"): Promise<{ id: string; auth: string }> {
    await cadastrar(app, { username: nome, password: SENHA_FICTICIA });
    const r = (await entrar(app, { username: nome, password: SENHA_FICTICIA })).json() as { accessToken: string; user: { id: string } };
    return { id: r.user.id, auth: `Bearer ${r.accessToken}` };
  }

  const enviar = (auth: string | undefined, tipo: string, corpo: Buffer | string, contentType = "image/jpeg") =>
    app.inject({
      method: "PUT",
      url: `/auth/me/${tipo}`,
      headers: { "content-type": contentType, ...(auth ? { authorization: auth } : {}) },
      payload: corpo,
    });

  it("o limite do corpo é o mesmo do tratamento da imagem", () => {
    assert.equal(LIMITE_CORPO_FOTO, LIMITE_BYTES_IMAGEM);
  });

  it("envia, mostra para qualquer um em WebP 512x512, responde 304 com o ETag e troca a versão", async () => {
    const ana = await conta();
    const r = await enviar(ana.auth, "avatar", await jpeg());
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.headers["cache-control"], "no-store");
    const { version } = r.json() as { version: string };

    const foto = await app.inject({ method: "GET", url: `/users/${ana.id}/avatar` });
    assert.equal(foto.statusCode, 200);
    assert.equal(foto.headers["content-type"], "image/webp");
    assert.equal(foto.headers.etag, `"${version}"`);
    assert.equal(foto.headers["cross-origin-resource-policy"], "cross-origin");
    const meta = await sharp(foto.rawPayload).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 512, 512]);

    const igual = await app.inject({ method: "GET", url: `/users/${ana.id}/avatar`, headers: { "if-none-match": `"${version}"` } });
    assert.equal(igual.statusCode, 304);

    const troca = await enviar(ana.auth, "avatar", await jpeg(300, 300));
    assert.notEqual((troca.json() as { version: string }).version, version);
  });

  it("banner sai em 1500x500 e cada tipo é independente", async () => {
    const ana = await conta();
    assert.equal((await enviar(ana.auth, "banner", await jpeg(3000, 2000))).statusCode, 200);
    const meta = await sharp((await app.inject({ method: "GET", url: `/users/${ana.id}/banner` })).rawPayload).metadata();
    assert.deepEqual([meta.width, meta.height], [1500, 500]);
    assert.equal((await app.inject({ method: "GET", url: `/users/${ana.id}/avatar` })).statusCode, 404);
  });

  it("apagar tira a foto; apagar de novo continua 204", async () => {
    const ana = await conta();
    await enviar(ana.auth, "avatar", await jpeg());
    const apagar = () => app.inject({ method: "DELETE", url: "/auth/me/avatar", headers: { authorization: ana.auth } });
    assert.equal((await apagar()).statusCode, 204);
    assert.equal((await apagar()).statusCode, 204);
    assert.equal((await app.inject({ method: "GET", url: `/users/${ana.id}/avatar` })).statusCode, 404);
  });

  it("recusa sem sessão, JSON, texto disfarçado de imagem, GIF e corpo grande demais", async () => {
    const ana = await conta();
    const imagem = await jpeg();
    assert.equal((await enviar(undefined, "avatar", imagem)).statusCode, 401);
    assert.equal((await enviar(ana.auth, "avatar", JSON.stringify({ a: 1 }), "application/json")).statusCode, 415);
    assert.equal((await enviar(ana.auth, "avatar", Buffer.from("não sou imagem"))).statusCode, 400);
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).gif().toBuffer();
    assert.equal((await enviar(ana.auth, "avatar", gif, "image/png")).statusCode, 400);
    assert.equal((await enviar(ana.auth, "avatar", Buffer.alloc(LIMITE_CORPO_FOTO + 1))).statusCode, 413);
    assert.equal((await app.inject({ method: "DELETE", url: "/auth/me/avatar" })).statusCode, 401);
  });

  it("id fora do formato dá 404; apagar a conta apaga as fotos", async () => {
    assert.equal((await app.inject({ method: "GET", url: "/users/nao-e-uuid/avatar" })).statusCode, 404);
    const ana = await conta();
    await enviar(ana.auth, "avatar", await jpeg());
    const excluir = await app.inject({
      method: "POST",
      url: "/auth/me/delete",
      headers: { authorization: ana.auth },
      payload: { password: SENHA_FICTICIA, confirmation: "EXCLUIR" },
    });
    assert.equal(excluir.statusCode, 204, excluir.body);
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      assert.equal((banco.prepare("SELECT COUNT(*) AS n FROM user_images").get() as { n: number }).n, 0);
    } finally {
      banco.close();
    }
  });
});
