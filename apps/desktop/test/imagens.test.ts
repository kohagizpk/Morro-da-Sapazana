// 1.6b, 1.6c e 2.1 · Fotos, ícone e pessoas do servidor: cliente da API com
// fetch simulado e as contas do recorte. Nenhum servidor é aberto.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BASE_API, enviarImagem, listarMembros, removerImagem, urlDaImagem, type Opcoes } from "../src/api.ts";
import { mensagemDeFalhaDaImagem } from "../src/mensagens.ts";
import { arrastar, RECORTE_INICIAL, retanguloVisivel, ZOOM_MAXIMO } from "../src/recorte.ts";

const TOKEN = "aaaa.bbbb.cccc";
const ID = "0b8c1f7e-1111-4222-8333-944455556666";
const VERSAO = "7d1e2f3a-aaaa-4bbb-8ccc-ddddeeeeffff";

function falso(status: number, corpo: unknown = "") {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    // 204 não pode ter corpo, nem vazio.
    return new Response(status === 204 ? null : typeof corpo === "string" ? corpo : JSON.stringify(corpo), { status });
  }) as unknown as typeof fetch;
  return { chamadas, opcoes: { buscar } satisfies Opcoes };
}

describe("imagens: cliente da API", () => {
  it("envia os bytes com o tipo da imagem e o Bearer, e confere a versão devolvida", async () => {
    const { chamadas, opcoes } = falso(200, { version: VERSAO });
    const imagem = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });
    const r = await enviarImagem(TOKEN, { tipo: "avatar" }, imagem, opcoes);
    assert.deepEqual(r, { ok: true, version: VERSAO });
    assert.equal(chamadas[0].url, `${BASE_API}/auth/me/avatar`);
    assert.equal(chamadas[0].init.method, "PUT");
    assert.deepEqual(chamadas[0].init.headers, { Authorization: `Bearer ${TOKEN}`, "Content-Type": "image/webp" });
    assert.equal(chamadas[0].init.body, imagem);
    assert.equal(chamadas[0].init.credentials, "omit");
  });

  it("o ícone vai para o servidor pelo id; id inválido nem chega à rede", async () => {
    const { chamadas, opcoes } = falso(200, { version: VERSAO });
    const imagem = new Blob(["x"], { type: "image/jpeg" });
    assert.equal((await enviarImagem(TOKEN, { tipo: "icone", serverId: ID }, imagem, opcoes)).ok, true);
    assert.equal(chamadas[0].url, `${BASE_API}/servers/${ID}/icon`);
    const recusada = await enviarImagem(TOKEN, { tipo: "icone", serverId: "../x" }, imagem, opcoes);
    assert.deepEqual(recusada, { ok: false, falha: { tipo: "dados-invalidos" } });
    assert.equal(chamadas.length, 1);
  });

  it("traduz os status do envio e recusa versão fora do formato", async () => {
    const imagem = new Blob(["x"], { type: "image/jpeg" });
    const falha = async (status: number) => {
      const r = await enviarImagem(TOKEN, { tipo: "banner" }, imagem, falso(status, { erro: "x" }).opcoes);
      return r.ok ? null : r.falha.tipo;
    };
    assert.equal(await falha(401), "sessao-invalida");
    assert.equal(await falha(404), "nao-encontrado");
    assert.equal(await falha(400), "dados-invalidos");
    assert.equal(await falha(413), "grande-demais");
    assert.equal(await falha(415), "formato-recusado");
    assert.equal(await falha(429), "limite");
    assert.equal(await falha(503), "erro-servidor");
    const estranha = await enviarImagem(TOKEN, { tipo: "banner" }, imagem, falso(200, { version: "<script>" }).opcoes);
    assert.deepEqual(estranha, { ok: false, falha: { tipo: "resposta-inesperada" } });
  });

  it("remove com DELETE e aceita 204", async () => {
    const { chamadas, opcoes } = falso(204);
    assert.deepEqual(await removerImagem(TOKEN, { tipo: "banner" }, opcoes), { ok: true });
    assert.equal(chamadas[0].url, `${BASE_API}/auth/me/banner`);
    assert.equal(chamadas[0].init.method, "DELETE");
    assert.equal(chamadas[0].init.body, undefined);
  });

  it("lista as pessoas do servidor só com id, @ e nome, e recusa dados fora do contrato", async () => {
    const pessoa = { id: ID, username: "kai_01", displayName: "Kai" };
    const { chamadas, opcoes } = falso(200, { members: [pessoa] });
    assert.deepEqual(await listarMembros(TOKEN, ID, opcoes), { ok: true, membros: [pessoa] });
    assert.equal(chamadas[0].url, `${BASE_API}/servers/${ID}/members`);
    const repetidas = await listarMembros(TOKEN, ID, falso(200, { members: [pessoa, pessoa] }).opcoes);
    assert.deepEqual(repetidas, { ok: false, falha: { tipo: "resposta-inesperada" } });
    const semNome = await listarMembros(TOKEN, ID, falso(200, { members: [{ id: ID }] }).opcoes);
    assert.equal(semNome.ok, false);
    assert.deepEqual(await listarMembros(TOKEN, ID, falso(404).opcoes), { ok: false, falha: { tipo: "nao-encontrado" } });
  });

  it("monta o endereço público da imagem; a versão só entra se for um UUID", () => {
    assert.equal(urlDaImagem({ tipo: "avatar", id: ID }), `${BASE_API}/users/${ID}/avatar`);
    assert.equal(urlDaImagem({ tipo: "banner", id: ID }, VERSAO), `${BASE_API}/users/${ID}/banner?v=${VERSAO}`);
    assert.equal(urlDaImagem({ tipo: "icone", id: ID }), `${BASE_API}/servers/${ID}/icon`);
    assert.equal(urlDaImagem({ tipo: "icone", id: ID }, "x&y=1"), `${BASE_API}/servers/${ID}/icon`);
    assert.equal(urlDaImagem({ tipo: "avatar", id: "../../x" }), null);
  });

  it("textos de falha em português, sem detalhes técnicos", () => {
    assert.match(mensagemDeFalhaDaImagem({ tipo: "grande-demais" }), /grande demais/);
    assert.match(mensagemDeFalhaDaImagem({ tipo: "limite", segundos: null }), /Muitos envios/);
    assert.match(mensagemDeFalhaDaImagem({ tipo: "nao-encontrado" }), /dono/);
    assert.match(mensagemDeFalhaDaImagem({ tipo: "sem-conexao" }), /conexão/);
  });
});

describe("recorte da imagem", () => {
  it("zoom 1 numa imagem larga mostra o meio, no formato da moldura", () => {
    const r = retanguloVisivel(2000, 1000, 240, 240, RECORTE_INICIAL);
    assert.deepEqual(r, { x: 500, y: 0, largura: 1000, altura: 1000 });
    const banner = retanguloVisivel(3000, 3000, 480, 160, RECORTE_INICIAL);
    assert.deepEqual(banner, { x: 0, y: 1000, largura: 3000, altura: 1000 });
  });

  it("aproximar mostra um pedaço menor e nunca sai da imagem", () => {
    const r = retanguloVisivel(1000, 1000, 240, 240, { zoom: 2, cx: 0, cy: 1 });
    assert.deepEqual(r, { x: 0, y: 500, largura: 500, altura: 500 });
    const alem = retanguloVisivel(1000, 1000, 240, 240, { zoom: 99, cx: 0.5, cy: 0.5 });
    assert.equal(alem.largura, 1000 / ZOOM_MAXIMO);
  });

  it("arrastar leva a imagem junto, trava nas bordas e volta sem grudar", () => {
    // Moldura 240: arrastar 60 px para a direita com zoom 2 mostra o que estava à esquerda.
    const a = arrastar(1000, 1000, 240, 240, { zoom: 2, cx: 0.5, cy: 0.5 }, 60, 0);
    assert.equal(retanguloVisivel(1000, 1000, 240, 240, a).x, 250 - 60 / (240 / 500));
    // Arrasto enorme para a direita para na borda esquerda da imagem.
    const borda = arrastar(1000, 1000, 240, 240, { zoom: 2, cx: 0.5, cy: 0.5 }, 5000, 0);
    assert.equal(retanguloVisivel(1000, 1000, 240, 240, borda).x, 0);
    // Voltar um pouco já anda: o excesso do arrasto anterior não ficou guardado.
    const volta = arrastar(1000, 1000, 240, 240, borda, -24, 0);
    assert.equal(retanguloVisivel(1000, 1000, 240, 240, volta).x, 24 / (240 / 500));
  });
});
