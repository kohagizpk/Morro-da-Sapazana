// Soundboard: envio, limites, permissões, entrega e exclusão dos sons do servidor.
// Contas fictícias, banco e pastas temporários, áudios montados byte a byte aqui.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { SOM_MAXIMO_BYTES, SONS_POR_SERVIDOR, type SomDoServidor } from "@sapazana/shared";
import type { FastifyInstance } from "fastify";
import { construirApp } from "../src/app.ts";
import { duracaoDoAudio } from "../src/duracaoAudio.ts";
import { CHAVE_TESTE, cadastrar, criarPastaTemporaria, criarServidor, entrar, type PastaTemporaria, SENHA_FICTICIA } from "./ajudantes.ts";

const FOLGA = { maximo: 1000, janelaMs: 60_000 };

// MP3 de 128 kbps a 44,1 kHz: cada quadro tem 417 bytes e dura 26,12 ms.
const mp3 = (quadros: number) => {
  const q = Buffer.alloc(417);
  q.set([0xff, 0xfb, 0x90, 0x00]);
  return Buffer.concat(Array(quadros).fill(q));
};
// OGG Opus: página de cabeçalho, de etiquetas e uma última com a posição final (48 kHz).
const pagina = (granular: number, dados: Buffer, flags = 0) => {
  const topo = Buffer.alloc(27);
  topo.write("OggS");
  topo[5] = flags;
  topo.writeBigInt64LE(BigInt(granular), 6);
  topo[26] = 1;
  return Buffer.concat([topo, Buffer.from([dados.length]), dados]);
};
const opus = (segundos: number) => {
  const cabeca = Buffer.alloc(19);
  cabeca.write("OpusHead");
  cabeca[8] = 1;
  cabeca.writeUInt16LE(312, 10); // pre-skip
  return Buffer.concat([pagina(0, cabeca, 2), pagina(0, Buffer.from("OpusTags".padEnd(20, "\0"))), pagina(Math.round(segundos * 48000) + 312, Buffer.alloc(40), 4)]);
};
const caixa = (nome: string, ...partes: Buffer[]) => {
  const corpo = Buffer.concat(partes);
  const topo = Buffer.alloc(8);
  topo.writeUInt32BE(8 + corpo.length);
  topo.write(nome, 4, "latin1");
  return Buffer.concat([topo, corpo]);
};
const m4a = (segundos: number) => {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12); // escala
  mvhd.writeUInt32BE(Math.round(segundos * 1000), 16);
  return Buffer.concat([caixa("ftyp", Buffer.from("M4A \0\0\0\0M4A isom")), caixa("moov", caixa("mvhd", mvhd)), caixa("mdat", Buffer.alloc(200))]);
};

describe("duração dos áudios", () => {
  it("lê OGG Opus, MP3 e M4A e recusa o que não tem duração", () => {
    assert.equal(duracaoDoAudio(opus(3), "audio/ogg"), 3000);
    assert.equal(duracaoDoAudio(mp3(100), "audio/mpeg"), 2612);
    assert.equal(duracaoDoAudio(Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0\x10"), Buffer.alloc(16), mp3(100)]), "audio/mpeg"), 2612);
    assert.equal(duracaoDoAudio(m4a(5), "audio/mp4"), 5000);
    assert.equal(duracaoDoAudio(Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0\0"), Buffer.alloc(300)]), "audio/mpeg"), null);
    assert.equal(duracaoDoAudio(Buffer.concat([Buffer.from("OggS"), Buffer.alloc(80)]), "audio/ogg"), null);
    assert.equal(duracaoDoAudio(caixa("ftyp", Buffer.from("M4A \0\0\0\0M4A ")), "audio/mp4"), null);
    assert.equal(duracaoDoAudio(opus(3).subarray(0, 40), "audio/ogg"), null);
  });
});

describe("soundboard (REST)", () => {
  let pasta: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    pasta = await criarPastaTemporaria();
    app = await construirApp({ caminhoBanco: pasta.caminhoBanco, chaveJwt: CHAVE_TESTE, limiteCadastro: FOLGA, limiteLogin: FOLGA });
  });
  afterEach(async () => {
    await app.close();
    await pasta.remover();
  });

  interface Conta { id: string; auth: string }
  async function conta(username: string): Promise<Conta> {
    const corpo = { username, password: SENHA_FICTICIA };
    assert.equal((await cadastrar(app, corpo)).statusCode, 201);
    const r = (await entrar(app, corpo)).json();
    return { id: r.user.id, auth: `Bearer ${r.accessToken}` };
  }
  const pedir = (method: string, url: string, quem: Conta, payload?: object) =>
    app.inject({ method: method as "GET", url, headers: { authorization: quem.auth }, payload });
  const enviar = async (S: string, quem: Conta | null, corpo: Buffer, nome = "Buzina", emoji = "") => {
    const r = await app.inject({
      method: "POST",
      url: `/servers/${S}/sounds?name=${encodeURIComponent(nome)}&emoji=${encodeURIComponent(emoji)}`,
      headers: { "content-type": "application/octet-stream", ...(quem ? { authorization: quem.auth } : {}) },
      payload: corpo,
    });
    return r;
  };
  const arquivos = () => readdirSync(path.join(pasta.pasta, "sounds"));

  // Ana é dona; Bia é admin; Caio é membro comum; Dani é de fora.
  async function cenario() {
    const [ana, bia, caio, dani] = [await conta("ana_som"), await conta("bia_som"), await conta("caio_som"), await conta("dani_som")];
    const S = (await criarServidor(app, ana.auth, { name: "Morro" })).json().server.id as string;
    const { code } = (await pedir("POST", `/servers/${S}/invites`, ana, {})).json().invite;
    for (const m of [bia, caio]) assert.equal((await pedir("POST", "/invites/accept", m, { code })).statusCode, 200);
    assert.equal((await pedir("PATCH", `/servers/${S}/members/${bia.id}`, ana, { admin: true })).statusCode, 204);
    return { ana, bia, caio, dani, S };
  }

  it("aceita OGG, MP3 e M4A de até 7 s e entrega o áudio com os cabeçalhos certos", async () => {
    const { ana, caio, S } = await cenario();
    const amostras: [string, Buffer][] = [["audio/ogg", opus(2)], ["audio/mpeg", mp3(200)], ["audio/mp4", m4a(6.9)]];
    const sons: SomDoServidor[] = [];
    for (const [tipo, bytes] of amostras) {
      const r = await enviar(S, ana, bytes, `  Som ${tipo.slice(6)}\n `, "🔔");
      assert.equal(r.statusCode, 201, r.body);
      const som = r.json().sound as SomDoServidor;
      assert.equal(som.type, tipo);
      assert.equal(som.size, bytes.length);
      assert.equal(som.createdBy, ana.id);
      assert.equal(som.emoji, "🔔");
      assert.equal(som.name, `Som ${tipo.slice(6)}`);
      sons.push(som);
    }
    const lista = (await pedir("GET", `/servers/${S}/sounds`, caio)).json().sounds as SomDoServidor[];
    assert.deepEqual(lista.map((s) => s.id).sort(), sons.map((s) => s.id).sort());

    const r = await pedir("GET", `/servers/${S}/sounds/${sons[0].id}`, caio);
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers["content-type"], "audio/ogg");
    assert.equal(r.headers["cache-control"], "private, max-age=86400");
    assert.equal(r.headers["cross-origin-resource-policy"], "cross-origin");
    assert.equal(r.headers["content-security-policy"], "default-src 'none'; sandbox");
    assert.ok(r.rawPayload.equals(amostras[0][1]));
    const etag = r.headers.etag as string;
    const igual = await app.inject({ method: "GET", url: `/servers/${S}/sounds/${sons[0].id}`, headers: { authorization: caio.auth, "if-none-match": etag } });
    assert.equal(igual.statusCode, 304);
  });

  it("recusa mais de 7 s, mais de 256 KB, formato falso e nome vazio", async () => {
    const { ana, S } = await cenario();
    assert.equal((await enviar(S, ana, mp3(268))).statusCode, 400); // 7,001 s
    assert.equal((await enviar(S, ana, mp3(267))).statusCode, 201); // 6,974 s
    assert.equal((await enviar(S, ana, opus(7.5))).statusCode, 400);
    assert.equal((await enviar(S, ana, m4a(8))).statusCode, 400);
    const grande = await enviar(S, ana, Buffer.concat([opus(2), Buffer.alloc(SOM_MAXIMO_BYTES)]));
    assert.equal(grande.statusCode, 413);
    // Cabeçalho de PNG, MP3 sem nenhum quadro e OGG de uma página só.
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
    assert.equal((await enviar(S, ana, png)).statusCode, 415);
    assert.equal((await enviar(S, ana, Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0\0"), Buffer.alloc(300)]))).statusCode, 400);
    assert.equal((await enviar(S, ana, Buffer.concat([Buffer.from("OggS"), Buffer.alloc(80)]))).statusCode, 400);
    assert.equal((await enviar(S, ana, mp3(10), " \n ")).statusCode, 400);
    // Só o MP3 bom ficou no disco: nada sobrou dos recusados.
    assert.equal(arquivos().length, 1, arquivos().join());
    assert.equal(((await pedir("GET", `/servers/${S}/sounds`, ana)).json().sounds as unknown[]).length, 1);
  });

  it("limita a 24 sons por servidor", async () => {
    const { ana, S } = await cenario();
    for (let i = 0; i < SONS_POR_SERVIDOR; i++) assert.equal((await enviar(S, ana, mp3(5), `Som ${i}`)).statusCode, 201);
    assert.equal((await enviar(S, ana, mp3(5), "Som 25")).statusCode, 409);
    assert.equal(arquivos().length, SONS_POR_SERVIDOR);
  });

  it("permissões: fora do servidor não vê; membro comum só ouve; admin e dono mexem", async () => {
    const { ana, bia, caio, dani, S } = await cenario();
    const feito = (await enviar(S, ana, mp3(20), "Da Ana")).json().sound as SomDoServidor;
    const url = `/servers/${S}/sounds`;
    // De fora: 404 em tudo, sem revelar nada.
    for (const [metodo, alvo] of [["GET", url], ["GET", `${url}/${feito.id}`], ["DELETE", `${url}/${feito.id}`]] as const)
      assert.equal((await pedir(metodo, alvo, dani)).statusCode, 404, `${metodo} ${alvo}`);
    assert.equal((await enviar(S, dani, mp3(20))).statusCode, 404);
    assert.equal((await app.inject({ method: "GET", url })).statusCode, 401);
    assert.equal((await enviar(S, null, mp3(20))).statusCode, 401);
    // Membro comum: lê, mas não sobe nem apaga.
    assert.equal((await pedir("GET", url, caio)).statusCode, 200);
    assert.equal((await enviar(S, caio, mp3(20))).statusCode, 403);
    assert.equal((await pedir("DELETE", `${url}/${feito.id}`, caio)).statusCode, 403);
    // Admin sobe e apaga o do dono; o som do admin o dono também apaga.
    const daBia = (await enviar(S, bia, mp3(20), "Da Bia")).json().sound as SomDoServidor;
    assert.equal((await pedir("DELETE", `${url}/${feito.id}`, bia)).statusCode, 204);
    assert.equal((await pedir("DELETE", `${url}/${daBia.id}`, ana)).statusCode, 204);
    assert.equal((await pedir("DELETE", `${url}/${daBia.id}`, ana)).statusCode, 404);
    assert.equal((await pedir("GET", `${url}/${feito.id}`, caio)).statusCode, 404);
    assert.equal(arquivos().length, 0);
  });

  it("quem enviou apaga o próprio som mesmo depois de deixar de ser admin", async () => {
    const { ana, bia, S } = await cenario();
    const dela = (await enviar(S, bia, mp3(20))).json().sound as SomDoServidor;
    assert.equal((await pedir("PATCH", `/servers/${S}/members/${bia.id}`, ana, { admin: false })).statusCode, 204);
    assert.equal((await enviar(S, bia, mp3(20))).statusCode, 403);
    assert.equal((await pedir("DELETE", `/servers/${S}/sounds/${dela.id}`, bia)).statusCode, 204);
  });

  it("excluir a conta da dona (servidor sem mais ninguém) apaga os sons e os arquivos", async () => {
    const ana = await conta("ana_so");
    const S = (await criarServidor(app, ana.auth, { name: "Sozinha" })).json().server.id as string;
    assert.equal((await enviar(S, ana, mp3(20))).statusCode, 201);
    assert.equal(arquivos().length, 1);
    const r = await pedir("POST", "/auth/me/delete", ana, { password: SENHA_FICTICIA, confirmation: "EXCLUIR" });
    assert.equal(r.statusCode, 204, r.body);
    assert.deepEqual(arquivos(), []);
  });

  it("a limpeza apaga arquivo sem linha no banco, mas só depois de uma hora", async () => {
    const { ana, S } = await cenario();
    assert.equal((await enviar(S, ana, mp3(20))).statusCode, 201);
    const { utimesSync, writeFileSync } = await import("node:fs");
    const velho = path.join(pasta.pasta, "sounds", "sobra");
    const novo = path.join(pasta.pasta, "sounds", "recente");
    writeFileSync(velho, "x");
    writeFileSync(novo, "x");
    const duasHoras = new Date(Date.now() - 2 * 3600_000);
    utimesSync(velho, duasHoras, duasHoras);
    await app.close();
    app = await construirApp({ caminhoBanco: pasta.caminhoBanco, chaveJwt: CHAVE_TESTE });
    await app.ready();
    assert.equal(existsSync(velho), false);
    assert.equal(existsSync(novo), true);
    assert.equal(arquivos().length, 2); // o som de verdade e o recente
  });
});
