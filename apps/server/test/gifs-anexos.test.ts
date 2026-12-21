// GIFs (pesquisa e favoritos) e anexos nas mensagens.
// Contas fictícias, banco temporário, app.inject e um fetch falso no lugar do Tenor e do Klipy.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ANEXO_MAXIMO_BYTES, FAVORITOS_GIF_MAXIMO } from "@sapazana/shared";
import type { FastifyInstance } from "fastify";
import { lerIntervalo, tipoDoArquivo } from "../src/anexos.ts";
import { construirApp, type OpcoesApp } from "../src/app.ts";
import {
  cadastrar,
  CHAVE_TESTE,
  criarPastaTemporaria,
  criarServidor,
  entrar,
  type PastaTemporaria,
  SENHA_FICTICIA,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const UM_DIA_MS = 24 * 60 * 60 * 1000;

const ftyp = (marca: string) =>
  Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from(`ftyp${marca}`, "latin1"), Buffer.alloc(20)]);
const AMOSTRAS: [string, Buffer][] = [
  ["image/jpeg", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)])],
  ["image/png", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)])],
  ["image/gif", Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20)])],
  ["image/webp", Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8 "), Buffer.alloc(10)])],
  ["image/avif", ftyp("avif")],
  ["image/heic", ftyp("heic")],
  ["video/mp4", ftyp("isom")],
  ["video/quicktime", ftyp("qt  ")],
  ["audio/mp4", ftyp("M4A ")],
  ["video/webm", Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)])],
  ["audio/mpeg", Buffer.concat([Buffer.from("ID3\x04"), Buffer.alloc(20)])],
  ["audio/mpeg", Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(20)])],
  ["audio/ogg", Buffer.concat([Buffer.from("OggS"), Buffer.alloc(20)])],
  ["audio/wav", Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVEfmt "), Buffer.alloc(10)])],
  ["audio/flac", Buffer.concat([Buffer.from("fLaC"), Buffer.alloc(20)])],
];
// GIF: JPEG, PNG, WebP e AVIF de verdade são refeitos sem EXIF (teste próprio abaixo).
const ARQUIVO = AMOSTRAS[2][1];

describe("tipo real dos anexos", () => {
  it("reconhece os formatos comuns pelos bytes", () => {
    for (const [tipo, bytes] of AMOSTRAS) assert.equal(tipoDoArquivo(bytes), tipo, tipo);
  });
  it("recusa o resto (PDF, texto, AAC, curto demais)", () => {
    assert.equal(tipoDoArquivo(Buffer.from("%PDF-1.7 qualquer coisa")), null);
    assert.equal(tipoDoArquivo(Buffer.from("só um texto com .mp3 no nome")), null);
    assert.equal(tipoDoArquivo(Buffer.concat([Buffer.from([0xff, 0xf1]), Buffer.alloc(20)])), null);
    assert.equal(tipoDoArquivo(Buffer.from([0xff, 0xd8, 0xff])), null);
  });
  it("lê um intervalo do Range", () => {
    assert.deepEqual(lerIntervalo("bytes=0-9", 100), { inicio: 0, fim: 9 });
    assert.deepEqual(lerIntervalo("bytes=90-", 100), { inicio: 90, fim: 99 });
    assert.deepEqual(lerIntervalo("bytes=-10", 100), { inicio: 90, fim: 99 });
    assert.deepEqual(lerIntervalo("bytes=50-500", 100), { inicio: 50, fim: 99 });
    assert.equal(lerIntervalo("bytes=100-", 100), null);
    assert.equal(lerIntervalo("bytes=0-1,5-6", 100), null);
  });
});

describe("GIFs e anexos pela API", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;
  let relogio = Date.parse("2026-12-19T12:00:00.000Z");
  let pedidos: string[] = [];

  const respostaTenor = {
    results: [
      {
        id: "111",
        media_formats: {
          gif: { url: "https://media.tenor.com/a/x.gif", dims: [320, 240] },
          tinygif: { url: "https://media.tenor.com/a/t.gif", dims: [200, 150] },
        },
      },
      { id: "222", media_formats: { gif: { url: "https://evil.example/x.gif", dims: [1, 1] } } },
    ],
  };
  const respostaKlipy = {
    result: true,
    data: {
      data: [
        {
          id: 9,
          slug: "sapo-feliz",
          file: {
            md: { gif: { url: "https://static.klipy.com/g/m.gif", width: 400, height: 300 } },
            sm: { gif: { url: "https://static.klipy.com/g/s.gif", width: 200, height: 150 } },
          },
        },
      ],
    },
  };
  const falso: typeof fetch = async (entrada) => {
    const url = String(entrada);
    pedidos.push(url);
    if (url.startsWith("https://tenor.googleapis.com/")) return Response.json(respostaTenor);
    if (url.startsWith("https://api.klipy.com/")) return Response.json(respostaKlipy);
    throw new Error("fora");
  };

  function abrir(extra: Partial<OpcoesApp> = {}) {
    return construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      agora: () => relogio,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
      limiteEnvioMensagens: LIMITE_FOLGADO,
      gifs: { tenor: "chave-tenor-secreta", klipy: "chave-klipy-secreta", buscar: falso },
      ...extra,
    });
  }

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    pedidos = [];
    app = await abrir();
  });
  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  async function conta(nome: string): Promise<{ id: string; auth: string }> {
    await cadastrar(app, { username: nome, password: SENHA_FICTICIA });
    const r = (await entrar(app, { username: nome, password: SENHA_FICTICIA })).json() as {
      accessToken: string;
      user: { id: string };
    };
    return { id: r.user.id, auth: `Bearer ${r.accessToken}` };
  }

  async function canal(auth: string): Promise<string> {
    const serverId = ((await criarServidor(app, auth, { name: "Morro" })).json() as { server: { id: string } }).server
      .id;
    const r = await app.inject({
      method: "POST",
      url: `/servers/${serverId}/channels`,
      headers: { authorization: auth, "content-type": "application/json" },
      payload: { name: "geral" },
    });
    return `/servers/${serverId}/channels/${(r.json() as { channel: { id: string } }).channel.id}/messages`;
  }

  const anexar = (
    auth: string | undefined,
    corpo: Buffer,
    contentType = "application/octet-stream",
    nome = "foto.jpg",
  ) =>
    app.inject({
      method: "POST",
      url: `/attachments?name=${encodeURIComponent(nome)}`,
      headers: { "content-type": contentType, ...(auth ? { authorization: auth } : {}) },
      payload: corpo,
    });

  const postar = (auth: string, url: string, corpo: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url,
      headers: { authorization: auth, "content-type": "application/json" },
      payload: corpo,
    });

  it("anexo: tipo pelos bytes, entrega com Range e entra na mensagem", async () => {
    const ana = await conta("sapo_anexo");
    assert.equal((await anexar(undefined, ARQUIVO)).statusCode, 401);
    const r = await anexar(ana.auth, ARQUIVO, "video/mp4", "férias\u0000/praia.jpg");
    assert.equal(r.statusCode, 201, r.body);
    const { attachment } = r.json() as { attachment: { id: string; type: string; name: string; size: number } };
    assert.deepEqual(
      { ...attachment, id: "" },
      { id: "", type: "image/gif", name: "fériaspraia.jpg", size: ARQUIVO.length },
    );

    assert.equal((await app.inject({ method: "GET", url: `/attachments/${attachment.id}` })).statusCode, 401);
    const inteiro = await app.inject({ method: "GET", headers: { authorization: ana.auth }, url: `/attachments/${attachment.id}` });
    assert.equal(inteiro.statusCode, 200);
    assert.match(String(inteiro.headers["cache-control"]), /no-store/);
    assert.equal(inteiro.headers["content-type"], "image/gif");
    assert.equal(inteiro.headers["cross-origin-resource-policy"], "cross-origin");
    assert.match(String(inteiro.headers["content-security-policy"]), /sandbox/);
    assert.deepEqual(inteiro.rawPayload, ARQUIVO);
    const parte = await app.inject({
      method: "GET",
      url: `/attachments/${attachment.id}`,
      headers: { authorization: ana.auth, range: "bytes=2-5" },
    });
    assert.equal(parte.statusCode, 206);
    assert.equal(parte.headers["content-range"], `bytes 2-5/${ARQUIVO.length}`);
    assert.deepEqual(parte.rawPayload, ARQUIVO.subarray(2, 6));
    assert.equal((await app.inject({ method: "GET", headers: { authorization: ana.auth }, url: `/attachments/${randomUUID()}` })).statusCode, 404);

    const url = await canal(ana.auth);
    const clientMessageId = randomUUID();
    const corpo = { text: "", clientMessageId, media: { kind: "file", id: attachment.id } };
    const enviada = await postar(ana.auth, url, corpo);
    assert.equal(enviada.statusCode, 201, enviada.body);
    assert.deepEqual((enviada.json() as { message: { media: unknown } }).message.media, {
      kind: "file",
      ...attachment,
    });
    assert.equal((await postar(ana.auth, url, corpo)).statusCode, 200);
    // Mesmo clientMessageId com outra mídia: conflito.
    const outro = (await anexar(ana.auth, ARQUIVO)).json() as { attachment: { id: string } };
    assert.equal(
      (await postar(ana.auth, url, { ...corpo, media: { kind: "file", id: outro.attachment.id } })).statusCode,
      409,
    );
    const lidas = (await app.inject({ method: "GET", url, headers: { authorization: ana.auth } })).json() as {
      messages: { media?: unknown }[];
    };
    assert.deepEqual(lidas.messages[0]?.media, { kind: "file", ...attachment });
  });

  it("exige vínculo atual no canal e na conversa privada, inclusive com Range", async () => {
    const ana = await conta("ana_midia");
    const bia = await conta("bia_midia");
    const caio = await conta("caio_midia");
    const caminho = await canal(ana.auth);
    const serverId = caminho.split("/")[2];
    const amizade = randomUUID();
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      banco.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(serverId, bia.id);
      banco.prepare("INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, accepted_at) VALUES (?, ?, ?, 'accepted', ?, ?)")
        .run(amizade, ana.id, bia.id, new Date(relogio).toISOString(), new Date(relogio).toISOString());
      for (const url of [caminho, `/friends/${amizade}/messages`]) {
        const { attachment: { id } } = (await anexar(ana.auth, ARQUIVO)).json() as { attachment: { id: string } };
        const ler = async (authorization: string) => (await app.inject({
          method: "GET", url: `/attachments/${id}`, headers: { authorization, range: "bytes=0-2" },
        })).statusCode;
        assert.equal(await ler(bia.auth), 404);
        assert.equal((await postar(ana.auth, url, { text: "", clientMessageId: randomUUID(), media: { kind: "file", id } })).statusCode, 201);
        assert.equal(await ler(bia.auth), 206);
        assert.equal(await ler(caio.auth), 404);
        if (url === caminho) banco.prepare("DELETE FROM server_members WHERE user_id = ?").run(bia.id);
        else banco.prepare("DELETE FROM friendships WHERE id = ?").run(amizade);
        assert.equal(await ler(bia.auth), 404);
      }
    } finally {
      banco.close();
    }
  });

  it("não publica a foto original quando a biblioteca não carrega", async () => {
    const ana = await conta("ana_exif");
    const hook = registerHooks({ resolve(nome, contexto, proximo) {
      if (nome.endsWith("/imagens.ts")) throw new Error("indisponível");
      return proximo(nome, contexto);
    } });
    try {
      assert.equal((await anexar(ana.auth, AMOSTRAS[0][1])).statusCode, 503);
      assert.deepEqual(readdirSync(path.join(temporaria.pasta, "anexos")), []);
    } finally {
      hook.deregister();
    }
  });

  it("confere a cota também após a conversão do JPEG", async () => {
    const sharp = (await import("sharp")).default;
    const pixels = Buffer.from(Array.from({ length: 192 * 192 * 3 }, (_, i) => i * i % 251));
    const foto = await sharp(pixels, { raw: { width: 192, height: 192, channels: 3 } }).jpeg({ quality: 35 }).toBuffer();
    await app.close();
    app = await abrir({ cotaTotalAnexos: foto.length });
    const ana = await conta("sapo_cota");
    assert.equal((await anexar(ana.auth, foto)).statusCode, 507);
    assert.deepEqual(readdirSync(path.join(temporaria.pasta, "anexos")), []);
    assert.equal((await anexar(ana.auth, ARQUIVO)).statusCode, 201);
  });

  it("anexo: recusa quando o espaço total do servidor acabou", async () => {
    await app.close();
    app = await abrir({ cotaTotalAnexos: ARQUIVO.length + 10 });
    const ana = await conta("sapo_ana");
    assert.equal((await anexar(ana.auth, ARQUIVO)).statusCode, 201);
    assert.equal((await anexar(ana.auth, ARQUIVO)).statusCode, 507);
  });

  it("anexo: recusa formato estranho, arquivo grande demais e anexo de outra conta", async () => {
    const ana = await conta("sapo_ana");
    const bia = await conta("sapo_bia");
    const r = await anexar(ana.auth, Buffer.from("isto não é música nenhuma, só texto"), "audio/mpeg", "musica.mp3");
    assert.equal(r.statusCode, 415);
    assert.equal((await anexar(ana.auth, Buffer.alloc(ANEXO_MAXIMO_BYTES + 1, 0xff))).statusCode, 413);
    // Nada sobra na pasta depois das recusas.
    assert.deepEqual(readdirSync(path.join(temporaria.pasta, "anexos")), []);

    const daBia = (await anexar(bia.auth, ARQUIVO)).json() as { attachment: { id: string } };
    const url = await canal(ana.auth);
    const tentativa = await postar(ana.auth, url, {
      text: "",
      clientMessageId: randomUUID(),
      media: { kind: "file", id: daBia.attachment.id },
    });
    assert.equal(tentativa.statusCode, 400);
  });

  it("anexo: foto JPEG perde o EXIF (GPS); sem Content-Length, recusa; cache só privado", async () => {
    const ana = await conta("sapo_exif");
    const sharp = (await import("sharp")).default;
    const foto = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#3a5" } })
      .jpeg()
      .withExifMerge({ IFD0: { Copyright: "segredo-do-gps" } })
      .toBuffer();
    assert.ok(foto.includes("segredo-do-gps"), "a amostra tem EXIF");
    const r = await anexar(ana.auth, foto);
    assert.equal(r.statusCode, 201, r.body);
    const { attachment } = r.json() as { attachment: { id: string; type: string; size: number } };
    const baixado = await app.inject({ method: "GET", headers: { authorization: ana.auth }, url: `/attachments/${attachment.id}` });
    assert.equal(attachment.type, "image/jpeg");
    assert.equal(baixado.rawPayload.length, attachment.size);
    assert.ok(!baixado.rawPayload.includes("segredo-do-gps"), "EXIF removido");
    assert.match(String(baixado.headers["cache-control"]), /^private/);
    // Imagem que a biblioteca não abre: recusa e não deixa sobra.
    assert.equal((await anexar(ana.auth, AMOSTRAS[0][1])).statusCode, 415);
    assert.equal((await anexar(ana.auth, AMOSTRAS[1][1])).statusCode, 415);

    const lisa = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#3a5" } });
    // AVIF e WebP grande gastariam memória demais para refazer: recusados.
    const avif = await anexar(ana.auth, await lisa(8, 8).avif().toBuffer());
    assert.equal(avif.statusCode, 415);
    assert.match(avif.body, /AVIF/);
    assert.equal((await anexar(ana.auth, await lisa(4001, 3000).webp().toBuffer())).statusCode, 415);
    assert.equal((await anexar(ana.auth, await lisa(400, 300).webp().toBuffer())).statusCode, 201);

    // PNG também perde metadados (EXIF/GPS).
    for (const [formato, mime] of [["png", "image/png"]] as const) {
      const comExif = await lisa(8, 8).png()
        .withExifMerge({ IFD0: { Copyright: "segredo-do-gps" } })
        .toBuffer();
      assert.ok(comExif.includes("segredo-do-gps"), `${formato} com EXIF`);
      const resp = await anexar(ana.auth, comExif);
      assert.equal(resp.statusCode, 201, resp.body);
      const { attachment: a } = resp.json() as { attachment: { id: string; type: string } };
      assert.equal(a.type, mime);
      const corpo = (await app.inject({ method: "GET", headers: { authorization: ana.auth }, url: `/attachments/${a.id}` })).rawPayload;
      assert.ok(!corpo.includes("segredo-do-gps"), `${formato} sem EXIF`);
    }

    const semTamanho = await app.inject({
      method: "POST",
      url: "/attachments?name=x.png",
      headers: { authorization: ana.auth, "content-type": "application/octet-stream" },
      // Fluxo: vai sem Content-Length.
      payload: Readable.from([ARQUIVO]),
    });
    assert.equal(semTamanho.statusCode, 411);
  });

  it("anexo sem mensagem some depois de um dia; com mensagem, fica", async () => {
    const ana = await conta("sapo_limpo");
    const solto = (await anexar(ana.auth, ARQUIVO)).json() as { attachment: { id: string } };
    const usado = (await anexar(ana.auth, ARQUIVO)).json() as { attachment: { id: string } };
    const url = await canal(ana.auth);
    assert.equal(
      (
        await postar(ana.auth, url, {
          text: "olha",
          clientMessageId: randomUUID(),
          media: { kind: "file", id: usado.attachment.id },
        })
      ).statusCode,
      201,
    );
    // Um GIF não tem $.id: antes, isso travava a limpeza de todos os anexos.
    const gif = { kind: "gif", url: "https://media.tenor.com/a/x.gif", width: 320, height: 240 };
    assert.equal((await postar(ana.auth, url, { text: "", clientMessageId: randomUUID(), media: gif })).statusCode, 201);
    await app.close();
    relogio += 2 * UM_DIA_MS;
    app = await abrir();
    const pasta = path.join(temporaria.pasta, "anexos");
    assert.equal((await app.inject({ method: "GET", headers: { authorization: ana.auth }, url: `/attachments/${solto.attachment.id}` })).statusCode, 404);
    assert.equal((await app.inject({ method: "GET", headers: { authorization: ana.auth }, url: `/attachments/${usado.attachment.id}` })).statusCode, 200);
    assert.deepEqual(readdirSync(pasta), [usado.attachment.id]);
    assert.equal(existsSync(path.join(pasta, solto.attachment.id)), false);
  });

  it("mensagem com GIF: só do Tenor ou do Klipy; texto vazio só com mídia", async () => {
    const ana = await conta("sapo_gif");
    const url = await canal(ana.auth);
    const gif = { kind: "gif", url: "https://media.tenor.com/a/x.gif", width: 320, height: 240 };
    const r = await postar(ana.auth, url, { text: "", clientMessageId: randomUUID(), media: gif });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual((r.json() as { message: { media: unknown } }).message.media, gif);
    for (const ruim of [
      { ...gif, url: "https://evil.example/x.gif" },
      { ...gif, url: "http://media.tenor.com/a/x.gif" },
      { ...gif, url: "https://media.tenor.com.evil.example/x.gif" },
      { ...gif, extra: 1 },
      { kind: "file", id: "nada" },
    ]) {
      assert.equal(
        (await postar(ana.auth, url, { text: "", clientMessageId: randomUUID(), media: ruim })).statusCode,
        400,
        JSON.stringify(ruim),
      );
    }
    assert.equal((await postar(ana.auth, url, { text: "", clientMessageId: randomUUID() })).statusCode, 400);
  });

  it("pesquisa nas duas fontes sem devolver as chaves; sem chave ou com falha, null", async () => {
    const ana = await conta("sapo_busca");
    const busca = (q: string) =>
      app.inject({
        method: "GET",
        url: `/gifs/search?q=${encodeURIComponent(q)}`,
        headers: { authorization: ana.auth },
      });
    const r = await busca("sapo feliz");
    assert.equal(r.statusCode, 200, r.body);
    assert.doesNotMatch(r.body, /secreta/);
    const corpo = r.json() as { tenor: unknown[]; klipy: unknown[] };
    assert.deepEqual(corpo.tenor, [
      {
        id: "tenor:111",
        url: "https://media.tenor.com/a/x.gif",
        preview: "https://media.tenor.com/a/t.gif",
        width: 320,
        height: 240,
      },
    ]);
    assert.deepEqual(corpo.klipy, [
      {
        id: "klipy:sapo-feliz",
        url: "https://static.klipy.com/g/m.gif",
        preview: "https://static.klipy.com/g/s.gif",
        width: 400,
        height: 300,
      },
    ]);
    assert.ok(pedidos.some((p) => p.includes("q=sapo%20feliz") && p.includes("key=chave-tenor-secreta")));
    assert.ok(pedidos.some((p) => p.includes("/chave-klipy-secreta/gifs/search")));
    assert.equal((await busca("")).statusCode, 400);
    assert.equal((await app.inject({ method: "GET", url: "/gifs/search?q=x" })).statusCode, 401);

    await app.close();
    app = await abrir({ gifs: { klipy: "k", buscar: async () => new Response("{}", { status: 500 }) } });
    const outra = await conta("sapo_busca2");
    const semTenor = await app.inject({
      method: "GET",
      url: "/gifs/search?q=x",
      headers: { authorization: outra.auth },
    });
    assert.deepEqual(semTenor.json(), { tenor: null, klipy: null });
  });

  it("favoritos ficam na conta, sem repetir, com teto", async () => {
    const ana = await conta("sapo_fav");
    const gif = (n: number) => ({
      id: `tenor:${n}`,
      url: `https://media.tenor.com/${n}.gif`,
      preview: `https://media.tenor.com/${n}t.gif`,
      width: 10,
      height: 10,
    });
    const favoritar = (corpo: unknown) =>
      app.inject({
        method: "PUT",
        url: "/gifs/favorites",
        headers: { authorization: ana.auth, "content-type": "application/json" },
        payload: corpo as object,
      });
    const lista = async () =>
      (
        (await app.inject({ method: "GET", url: "/gifs/favorites", headers: { authorization: ana.auth } })).json() as {
          favorites: { id: string }[];
        }
      ).favorites.map((g) => g.id);

    assert.equal((await favoritar(gif(1))).statusCode, 204);
    relogio += 1000;
    assert.equal((await favoritar(gif(2))).statusCode, 204);
    assert.equal((await favoritar(gif(2))).statusCode, 204);
    assert.deepEqual(await lista(), ["tenor:2", "tenor:1"]);
    assert.equal((await favoritar({ ...gif(3), url: "https://evil.example/x.gif" })).statusCode, 400);
    assert.equal(
      (await app.inject({ method: "DELETE", url: "/gifs/favorites/tenor%3A1", headers: { authorization: ana.auth } }))
        .statusCode,
      204,
    );
    assert.deepEqual(await lista(), ["tenor:2"]);

    for (let n = 10; (await lista()).length < FAVORITOS_GIF_MAXIMO; n++)
      assert.equal((await favoritar(gif(n))).statusCode, 204);
    assert.equal((await favoritar(gif(9999))).statusCode, 409);
  });
});
