// Juntos: busca (YouTube falso), fila do canal de voz e histórico do servidor.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { midiaJuntosValida } from "@sapazana/shared";
import type { FastifyInstance } from "fastify";
import { construirApp } from "../src/app.ts";
import { segundosIso } from "../src/juntos.ts";
import { CHAVE_TESTE, cadastrar, criarPastaTemporaria, criarServidor, entrar, type PastaTemporaria, SENHA_FICTICIA } from "./ajudantes.ts";

const FOLGA = { maximo: 1000, janelaMs: 60_000 };
const ID = "dQw4w9WgXcQ";

describe("juntos (REST)", () => {
  let pasta: PastaTemporaria;
  let app: FastifyInstance;
  const pedidos: string[] = [];

  beforeEach(async () => {
    pedidos.length = 0;
    pasta = await criarPastaTemporaria();
    const buscar = (async (url: string) => {
      pedidos.push(url);
      const corpo = url.includes("/oembed")
        ? { title: "Do link" }
        : url.includes("/search?")
          ? { items: [{ id: { videoId: ID } }] }
          : { items: [{ id: ID, snippet: { title: "Achado" }, contentDetails: { duration: "PT4M5S" } }] };
      return new Response(JSON.stringify(corpo));
    }) as typeof fetch;
    app = await construirApp({ caminhoBanco: pasta.caminhoBanco, chaveJwt: CHAVE_TESTE, limiteCadastro: FOLGA, limiteLogin: FOLGA, juntos: { youtube: "chave-falsa", buscar } });
  });
  afterEach(async () => {
    await app.close();
    await pasta.remover();
  });

  async function conta(nome: string): Promise<string> {
    await cadastrar(app, { username: nome, password: SENHA_FICTICIA });
    return `Bearer ${(await entrar(app, { username: nome, password: SENHA_FICTICIA })).json().accessToken}`;
  }
  const pedir = (authorization: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, headers: { authorization }, ...(payload ? { payload } : {}) });

  it("lê a duração do YouTube", () => {
    assert.equal(segundosIso("PT4M5S"), 245);
    assert.equal(segundosIso("PT1H2S"), 3602);
    assert.equal(segundosIso("x"), 0);
  });

  it("busca, guarda a fila e o histórico, só para quem é do servidor", async () => {
    const dona = await conta("dona_juntos");
    const fora = await conta("fora_juntos");
    const serverId = (await criarServidor(app, dona, { name: "Casa" })).json().server.id;
    const canal = await pedir(dona, "POST", `/servers/${serverId}/channels`, { name: "Voz", kind: "voice" });
    const base = `/servers/${serverId}/channels/${canal.json().channel.id}/juntos`;

    const busca = `/servers/${serverId}/juntos/search?q=musica`;
    assert.deepEqual((await pedir(dona, "GET", busca)).json().results, [{ id: ID, title: "Achado", duration: 245 }]);
    await pedir(dona, "GET", busca);
    assert.equal(pedidos.length, 2, "busca repetida não gasta a cota");
    const porLink = await pedir(dona, "GET", `/servers/${serverId}/juntos/search?q=${encodeURIComponent(`https://youtu.be/${ID}`)}`);
    assert.equal(porLink.json().results[0].title, "Do link");
    assert.equal((await pedir(fora, "GET", busca)).statusCode, 404);
    assert.equal((await pedir(fora, "GET", base)).statusCode, 404);

    const video = { id: ID, title: "Achado", duration: 245 };
    assert.equal((await pedir(dona, "POST", `${base}/queue`, video)).statusCode, 204);
    assert.equal((await pedir(dona, "POST", `${base}/queue`, { id: "x", title: "a", duration: 1 })).statusCode, 400);
    const { queue } = (await pedir(dona, "GET", base)).json();
    assert.equal(queue.length, 1);
    assert.equal((await pedir(dona, "POST", `${base}/next`, {})).json().item.id, ID);
    assert.equal((await pedir(dona, "POST", `${base}/next`, {})).json().item, null);
    await pedir(dona, "POST", `${base}/queue`, video);
    const outra = (await pedir(dona, "GET", base)).json().queue[0].key;
    assert.equal((await pedir(dona, "DELETE", `${base}/queue/${outra}`)).statusCode, 204);

    const historico = `/servers/${serverId}/juntos/history`;
    await pedir(dona, "POST", historico, { ...video, position: 30 });
    assert.equal((await pedir(dona, "POST", historico, { ...video, position: 90 })).statusCode, 204);
    const fim = (await pedir(dona, "GET", base)).json();
    assert.deepEqual(fim, { queue: [], history: [{ ...video, position: 90 }] });
  });
});

describe("juntos: só o áudio", () => {
  it("aceita a marca de música e recusa outras chaves", () => {
    assert.equal(midiaJuntosValida({ tipo: "youtube", id: ID, musica: true }), true);
    assert.equal(midiaJuntosValida({ tipo: "youtube", id: ID }), true);
    assert.equal(midiaJuntosValida({ tipo: "youtube", id: ID, musica: false }), false);
    assert.equal(midiaJuntosValida({ tipo: "youtube", id: ID, outra: true }), false);
  });
});
