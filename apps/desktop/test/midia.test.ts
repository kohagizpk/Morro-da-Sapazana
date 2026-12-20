// GIFs e anexos no cliente da API, com um fetch simulado. Dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BASE_API,
  consultarTurn,
  baixarAnexo,
  enviarAnexo,
  enviarMensagem,
  favoritarGif,
  listarMensagens,
  pesquisarGifs,
  urlDoAnexo,
  type Opcoes,
} from "../src/api.ts";

const TOKEN = "aaaa.bbbb.cccc";
const CANAL = "0b8c1f7e-1111-4222-8333-944455556666";
const SERVIDOR = "0b8c1f7e-2222-4222-8333-944455556666";
const ANEXO = "0b8c1f7e-3333-4222-8333-944455556666";
const GIF = {
  id: "tenor:1",
  url: "https://media.tenor.com/a.gif",
  preview: "https://media.tenor.com/t.gif",
  width: 320,
  height: 240,
};

function falso(status: number, corpo: unknown) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return new Response(status === 204 ? null : JSON.stringify(corpo), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { chamadas, opcoes: { buscar } satisfies Opcoes };
}

const mensagem = (extra: Record<string, unknown>) => ({
  id: "0b8c1f7e-4444-4222-8333-944455556666",
  channelId: CANAL,
  createdAt: "2026-12-19T00:00:00.000Z",
  text: "",
  author: { id: "0b8c1f7e-5555-4222-8333-944455556666", username: "kai_01", displayName: "Kai" },
  ...extra,
});

describe("GIFs e anexos no cliente", () => {
  it("lê mensagens com GIF ou anexo e recusa mídia fora do formato", async () => {
    const gif = { kind: "gif", url: GIF.url, width: 320, height: 240 };
    const arquivo = { kind: "file", id: ANEXO, type: "video/mp4", name: "praia.mp4", size: 1000 };
    const ok = falso(200, {
      messages: [
        mensagem({ media: gif }),
        mensagem({ id: "0b8c1f7e-6666-4222-8333-944455556666", media: arquivo, text: "olha" }),
      ],
      nextCursor: null,
    });
    const r = await listarMensagens(TOKEN, SERVIDOR, CANAL, null, ok.opcoes);
    assert.ok(r.ok);
    assert.deepEqual(
      r.pagina.messages.map((m) => m.media),
      [gif, arquivo],
    );

    for (const media of [
      { ...gif, url: "https://evil.example/a.gif" },
      { ...arquivo, type: "text/html" },
      { ...arquivo, extra: 1 },
    ]) {
      const ruim = await listarMensagens(
        TOKEN,
        SERVIDOR,
        CANAL,
        null,
        falso(200, { messages: [mensagem({ media })], nextCursor: null }).opcoes,
      );
      assert.deepEqual(ruim, { ok: false, falha: { tipo: "resposta-inesperada" } }, JSON.stringify(media));
    }
    // Texto vazio só com mídia.
    const semMidia = await listarMensagens(
      TOKEN,
      SERVIDOR,
      CANAL,
      null,
      falso(200, { messages: [mensagem({})], nextCursor: null }).opcoes,
    );
    assert.equal(semMidia.ok, false);
  });

  it("envia a mídia junto com a mensagem", async () => {
    const media = { kind: "file" as const, id: ANEXO };
    const f = falso(201, {
      message: mensagem({ media: { kind: "file", id: ANEXO, type: "image/png", name: "a.png", size: 5 } }),
    });
    const r = await enviarMensagem(
      TOKEN,
      SERVIDOR,
      CANAL,
      { text: "", clientMessageId: "0b8c1f7e-7777-4222-8333-944455556666", media },
      f.opcoes,
    );
    assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(String(f.chamadas[0]?.init.body)), {
      text: "",
      clientMessageId: "0b8c1f7e-7777-4222-8333-944455556666",
      media,
    });
  });

  it("pesquisa: fonte indisponível chega como null; GIF de fora derruba a resposta", async () => {
    const f = falso(200, { tenor: [GIF], klipy: null });
    assert.deepEqual(await pesquisarGifs(TOKEN, " sapo feliz ", f.opcoes), { ok: true, tenor: [GIF], klipy: null });
    assert.equal(f.chamadas[0]?.url, `${BASE_API}/gifs/search?q=sapo%20feliz`);
    const ruim = await pesquisarGifs(
      TOKEN,
      "x",
      falso(200, { tenor: [{ ...GIF, preview: "https://evil.example/t.gif" }], klipy: [] }).opcoes,
    );
    assert.equal(ruim.ok, false);
  });

  it("favoritar manda só os campos do GIF; 409 vira cota", async () => {
    const f = falso(204, null);
    assert.deepEqual(await favoritarGif(TOKEN, { ...GIF, extra: "x" } as typeof GIF, f.opcoes), { ok: true });
    assert.deepEqual(JSON.parse(String(f.chamadas[0]?.init.body)), GIF);
    assert.deepEqual(await favoritarGif(TOKEN, GIF, falso(409, { erro: "x" }).opcoes), {
      ok: false,
      falha: { tipo: "cota" },
    });
  });

  it("leitura de anexo usa apenas o cabeçalho de sessão e confere o tamanho", async () => {
    const dados = { id: ANEXO, name: "foto.png", type: "image/png", size: 3 };
    const buscar: typeof fetch = async (url, opcoes) => {
      assert.equal(url, `${BASE_API}/attachments/${ANEXO}`);
      assert.equal(new Headers(opcoes?.headers).get("authorization"), `Bearer ${TOKEN}`);
      assert.equal(opcoes?.cache, "no-store");
      assert.equal(opcoes?.redirect, "error");
      return new Response("abc", { headers: { "content-type": dados.type } });
    };
    assert.ok((await baixarAnexo(TOKEN, dados, { buscar })).ok);
    assert.equal((await baixarAnexo(TOKEN, { ...dados, size: 4 }, { buscar })).ok, false);
    assert.deepEqual(await baixarAnexo(TOKEN, dados, falso(401, {}).opcoes), { ok: false, falha: { tipo: "sessao-invalida" } });
  });

  it("anexo vai em bytes, com o nome na URL, e volta conferido", async () => {
    const arquivo = new File([new Uint8Array([1, 2, 3])], "férias.mp3", { type: "audio/mpeg" });
    const f = falso(201, { attachment: { id: ANEXO, type: "audio/mpeg", name: "férias.mp3", size: 3 } });
    assert.deepEqual(await enviarAnexo(TOKEN, arquivo, f.opcoes), {
      ok: true,
      anexo: { id: ANEXO, type: "audio/mpeg", name: "férias.mp3", size: 3 },
    });
    assert.equal(f.chamadas[0]?.url, `${BASE_API}/attachments?name=f%C3%A9rias.mp3`);
    assert.equal((f.chamadas[0]?.init.headers as Record<string, string> | undefined)?.["Content-Type"], "audio/mpeg");
    assert.equal(f.chamadas[0]?.init.body, arquivo);
    const estranho = falso(201, { attachment: { id: ANEXO, type: "application/pdf", name: "x", size: 3 } });
    assert.deepEqual(await enviarAnexo(TOKEN, arquivo, estranho.opcoes), {
      ok: false,
      falha: { tipo: "resposta-inesperada" },
    });
    assert.equal(urlDoAnexo("../x"), null);
  });
});

it("TURN aceita apenas endereços de retransmissão e usa o token no cabeçalho", async () => {
  const turn = { urls: ["turn:exemplo.test:3478"], username: "temporario", credential: "teste" };
  const { opcoes, chamadas } = falso(200, turn);
  assert.deepEqual(await consultarTurn(TOKEN, SERVIDOR, CANAL, opcoes), turn);
  assert.equal(chamadas[0].url, `${BASE_API}/servers/${SERVIDOR}/channels/${CANAL}/turn`);
  assert.equal(new Headers(chamadas[0].init.headers).get("authorization"), `Bearer ${TOKEN}`);
  assert.equal(await consultarTurn(TOKEN, SERVIDOR, CANAL, falso(200, { ...turn, urls: ["https://ruim.test"] }).opcoes), null);
  assert.equal(await consultarTurn(TOKEN, SERVIDOR, CANAL, falso(204, null).opcoes), null);
});
