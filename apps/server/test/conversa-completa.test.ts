// Respostas, reações, fixadas, apagar e silenciar; e as correções de convite,
// herança do servidor, troca de senha e limite de login por conta.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Mensagem } from "@sapazana/shared";
import type { FastifyInstance } from "fastify";
import { construirApp } from "../src/app.ts";
import { ERROS_POR_CONTA } from "../src/auth/login.ts";
import { RETENCAO_MENSAGENS_MS } from "../src/mensagens.ts";
import { CHAVE_TESTE, cadastrar, criarPastaTemporaria, criarServidor, entrar, type PastaTemporaria, SENHA_FICTICIA } from "./ajudantes.ts";

const FOLGA = { maximo: 1000, janelaMs: 60_000 };
let pasta: PastaTemporaria;
let app: FastifyInstance;
let relogio: number;

const abrir = () => construirApp({
  caminhoBanco: pasta.caminhoBanco, chaveJwt: CHAVE_TESTE, agora: () => relogio,
  limiteCadastro: FOLGA, limiteLogin: FOLGA, limiteEnvioMensagens: FOLGA,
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

async function comunidade(dona: Conta, ...membros: Conta[]) {
  const id = (await criarServidor(app, dona.auth, { name: "Comunidade" })).json().server.id as string;
  const { code } = (await pedir("POST", `/servers/${id}/invites`, dona, {})).json().invite;
  for (const m of membros) assert.equal((await pedir("POST", "/invites/accept", m, { code })).statusCode, 200);
  const canal = (await pedir("POST", `/servers/${id}/channels`, dona, { name: "geral" })).json().channel.id as string;
  return { id, code, canal, base: `/servers/${id}/channels/${canal}` };
}
async function amizade(a: Conta, b: Conta, usernameB: string) {
  const { request } = (await pedir("POST", "/friends/requests", a, { username: usernameB })).json();
  assert.equal((await pedir("POST", `/friends/requests/${request.id}/accept`, b, {})).statusCode, 204);
  return { id: request.id as string, base: `/friends/${request.id}` };
}
async function dizer(quem: Conta, base: string, text: string, extra: object = {}): Promise<Mensagem> {
  const r = await pedir("POST", `${base}/messages`, quem, { text, clientMessageId: randomUUID(), ...extra });
  assert.equal(r.statusCode, 201, r.body);
  return r.json().message;
}
const lista = async (quem: Conta, base: string) => (await pedir("GET", `${base}/messages`, quem)).json().messages as Mensagem[];

beforeEach(async () => {
  pasta = await criarPastaTemporaria();
  relogio = Date.now();
  app = await abrir();
});
afterEach(async () => {
  await app.close();
  await pasta.remover();
});

describe("conversa completa", () => {
  it("resposta cita a original; apagada, fica sem autor; de outro canal, sai sem citação", async () => {
    const [ana, bia] = [await conta("ana"), await conta("bia")];
    const { base } = await comunidade(ana, bia);
    const dm = await amizade(ana, bia, "bia");
    const original = await dizer(ana, base, `${"🐸".repeat(300)}`);
    const resposta = await dizer(bia, base, "oi", { replyTo: original.id });
    assert.equal(resposta.reply?.author?.id, ana.id);
    assert.equal([...(resposta.reply?.text ?? "")].length, 200);
    const alheia = await dizer(ana, dm.base, "segredo", { replyTo: original.id });
    assert.equal(alheia.reply, undefined);
    assert.equal((await pedir("POST", `${base}/messages`, bia, { text: "x", clientMessageId: randomUUID(), replyTo: "x" })).statusCode, 400);

    assert.equal((await pedir("DELETE", `${base}/messages/${original.id}`, bia)).statusCode, 403);
    assert.equal((await pedir("DELETE", `${base}/messages/${original.id}`, ana)).statusCode, 204);
    const [so] = await lista(ana, base);
    assert.deepEqual(so.reply, { id: original.id, author: null, text: "" });
    // Dona apaga a de outra pessoa; na conversa privada, só quem escreveu.
    assert.equal((await pedir("DELETE", `${base}/messages/${resposta.id}`, ana)).statusCode, 204);
    assert.equal((await pedir("DELETE", `${dm.base}/messages/${alheia.id}`, bia)).statusCode, 403);
  });

  it("reações somam por emoji, dizem as minhas e recusam texto, estranhos e o 21º emoji", async () => {
    const [ana, bia, eva] = [await conta("ana"), await conta("bia"), await conta("eva")];
    const { base } = await comunidade(ana, bia);
    const { id } = await dizer(ana, base, "oi");
    const url = (emoji: string) => `${base}/messages/${id}/reactions/${encodeURIComponent(emoji)}`;
    assert.equal((await pedir("PUT", url("❤️"), ana)).statusCode, 200);
    assert.equal((await pedir("PUT", url("❤️"), ana)).statusCode, 200);
    const r = await pedir("PUT", url("❤️"), bia);
    assert.deepEqual(r.json().message.reactions, [{ emoji: "❤️", count: 2, me: true }]);
    await pedir("DELETE", url("❤️"), bia);
    assert.deepEqual((await lista(bia, base))[0].reactions, [{ emoji: "❤️", count: 1, me: false }]);
    for (const ruim of ["a", "1", "❤️❤️", "<b>"]) assert.equal((await pedir("PUT", url(ruim), ana)).statusCode, 400, ruim);
    assert.equal((await pedir("PUT", url("🐸"), eva)).statusCode, 404);
    const outros = [..."😀😃😄😁😆😅🤣😂🙂🙃🫠😉😊😇🥰😍🤩😘😗"];
    for (const e of outros) assert.equal((await pedir("PUT", url(e), ana)).statusCode, 200, e);
    assert.equal((await pedir("PUT", url("🐸"), ana)).statusCode, 409);
    assert.equal((await pedir("PUT", url("😀"), bia)).statusCode, 200);
  });

  it("fixar: admin no servidor, os dois na privada; fixada não vence, e vence ao desafixar", async () => {
    const [ana, bia] = [await conta("ana"), await conta("bia")];
    const { base } = await comunidade(ana, bia);
    const dm = await amizade(ana, bia, "bia");
    const m = await dizer(bia, base, "regras");
    const solta = await dizer(bia, base, "solta");
    const pin = `${base}/messages/${m.id}/pin`;
    assert.equal((await pedir("PUT", pin, bia)).statusCode, 403);
    assert.ok((await pedir("PUT", pin, ana)).json().message.pinnedAt);
    const privada = await dizer(ana, dm.base, "x");
    assert.equal((await pedir("PUT", `${dm.base}/messages/${privada.id}/pin`, bia)).statusCode, 200);

    await app.close();
    relogio += RETENCAO_MENSAGENS_MS + 1000;
    app = await abrir();
    const fixadas = (await pedir("GET", `${base}/pins`, bia)).json().messages as Mensagem[];
    assert.deepEqual(fixadas.map((f) => f.id), [m.id]);
    assert.equal((await pedir("DELETE", `${base}/messages/${solta.id}`, bia)).statusCode, 404);
    const tirada = await pedir("DELETE", pin, ana);
    assert.equal(tirada.statusCode, 200);
    assert.equal(tirada.json().message.pinnedAt, undefined);
    assert.deepEqual((await pedir("GET", `${base}/pins`, bia)).json(), { messages: [] });
  });

  it("apagar a mensagem apaga o anexo e o arquivo na hora", async () => {
    const ana = await conta("ana");
    const { base } = await comunidade(ana);
    const gif = Buffer.from("GIF89a-0123456789012345678901234567890");
    const { attachment } = (await app.inject({
      method: "POST", url: "/attachments?name=a.gif", payload: gif,
      headers: { authorization: ana.auth, "content-type": "application/octet-stream" },
    })).json();
    const arquivo = path.join(pasta.pasta, "anexos", attachment.id);
    const media = { kind: "file", id: attachment.id };
    const [a, b] = [await dizer(ana, base, "", { media }), await dizer(ana, base, "", { media })];
    await pedir("DELETE", `${base}/messages/${a.id}`, ana);
    assert.ok(existsSync(arquivo), "outra mensagem ainda usa");
    await pedir("DELETE", `${base}/messages/${b.id}`, ana);
    assert.deepEqual(readdirSync(path.dirname(arquivo)), []);
    assert.equal((await pedir("GET", `/attachments/${attachment.id}`, ana)).statusCode, 404);
  });

  it("silenciar: só o que a conta participa, e cada conta vê o seu", async () => {
    const [ana, bia, eva] = [await conta("ana"), await conta("bia"), await conta("eva")];
    const s = await comunidade(ana, bia);
    const dm = await amizade(ana, bia, "bia");
    for (const alvo of [s.id, s.canal, dm.id, s.id]) assert.equal((await pedir("PUT", `/mutes/${alvo}`, bia)).statusCode, 204);
    assert.deepEqual((await pedir("GET", "/mutes", bia)).json(), { muted: [s.id, s.canal, dm.id].sort() });
    assert.deepEqual((await pedir("GET", "/mutes", ana)).json(), { muted: [] });
    assert.equal((await pedir("PUT", `/mutes/${s.id}`, eva)).statusCode, 404);
    assert.equal((await pedir("DELETE", `/mutes/${s.id}`, bia)).statusCode, 204);
    assert.deepEqual((await pedir("GET", "/mutes", bia)).json(), { muted: [s.canal, dm.id].sort() });
  });
});

describe("correções da auditoria", () => {
  it("quem foi expulso não volta com o mesmo convite", async () => {
    const [ana, bia] = [await conta("ana"), await conta("bia")];
    const s = await comunidade(ana, bia);
    assert.equal((await pedir("DELETE", `/servers/${s.id}/members/${bia.id}`, ana)).statusCode, 204);
    assert.equal((await pedir("POST", "/invites/accept", bia, { code: s.code })).statusCode, 404);
  });

  it("banida não volta por convite nenhum até ser desbanida; os outros convites continuam", async () => {
    const [ana, bia, eva] = [await conta("ana"), await conta("bia"), await conta("eva")];
    const s = await comunidade(ana, bia, eva);
    const ban = (quem: Conta, alvo: Conta, metodo = "PUT") => pedir(metodo, `/servers/${s.id}/bans/${alvo.id}`, quem);
    assert.equal((await ban(bia, eva)).statusCode, 403);
    assert.equal((await pedir("PATCH", `/servers/${s.id}/members/${eva.id}`, ana, { admin: true })).statusCode, 204);
    assert.equal((await ban(eva, ana)).statusCode, 403, "admin não bane a dona");
    assert.equal((await ban(eva, bia)).statusCode, 204);
    assert.deepEqual((await pedir("GET", "/servers", bia)).json(), { servers: [] });
    const novo = (await pedir("POST", `/servers/${s.id}/invites`, ana, {})).json().invite.code;
    for (const code of [s.code, novo]) assert.equal((await pedir("POST", "/invites/accept", bia, { code })).statusCode, 404);
    assert.deepEqual((await pedir("GET", `/servers/${s.id}/bans`, ana)).json(), { bans: [{ id: bia.id, username: "bia", displayName: "bia" }] });
    assert.equal((await pedir("GET", `/servers/${s.id}/bans`, bia)).statusCode, 404);
    assert.equal((await ban(ana, bia, "DELETE")).statusCode, 204);
    assert.equal((await pedir("POST", "/invites/accept", bia, { code: s.code })).statusCode, 200);
  });

  it("admin não tira de outro admin o silêncio posto pela dona", async () => {
    const [ana, bia, eva] = [await conta("ana"), await conta("bia"), await conta("eva")];
    const s = await comunidade(ana, bia, eva);
    const mudar = (quem: Conta, alvo: Conta, m: object) => pedir("PATCH", `/servers/${s.id}/members/${alvo.id}`, quem, m);
    const silenciados = async () => (await pedir("GET", `/servers/${s.id}/moderation`, ana)).json().muted;
    await mudar(ana, bia, { muted: true });
    await mudar(ana, bia, { admin: true });
    assert.deepEqual(await silenciados(), [], "virar admin tira o silêncio");
    await mudar(ana, eva, { admin: true });
    await mudar(ana, bia, { muted: true });
    assert.equal((await mudar(eva, bia, { admin: true })).statusCode, 204);
    assert.deepEqual(await silenciados(), [bia.id]);
  });

  it("apagar o servidor leva canais, mensagens e convites", async () => {
    const [ana, bia] = [await conta("ana"), await conta("bia")];
    const s = await comunidade(ana, bia);
    await dizer(bia, s.base, "oi");
    assert.equal((await pedir("DELETE", `/servers/${s.id}`, ana)).statusCode, 204);
    assert.equal((await pedir("GET", `${s.base}/messages`, bia)).statusCode, 404);
    assert.equal((await pedir("POST", "/invites/accept", bia, { code: s.code })).statusCode, 404);
    assert.equal((await pedir("DELETE", `/servers/${s.id}`, ana)).statusCode, 404);
  });

  it("quem herda o servidor perde o silêncio; o de outros membros fica", async () => {
    const [ana, bia, eva] = [await conta("ana"), await conta("bia"), await conta("eva")];
    const s = await comunidade(ana, bia, eva);
    for (const p of [bia, eva]) await pedir("PATCH", `/servers/${s.id}/members/${p.id}`, ana, { muted: true, deafened: true });
    assert.equal((await pedir("POST", "/auth/me/delete", ana, { password: SENHA_FICTICIA, confirmation: "EXCLUIR" })).statusCode, 204);
    const m = (await pedir("GET", `/servers/${s.id}/moderation`, bia)).json();
    assert.ok(!JSON.stringify(m.muted ?? m).includes(bia.id) || m.owner === bia.id);
    assert.deepEqual([m.muted, m.deafened], [[eva.id], [eva.id]], JSON.stringify(m));
  });

  it("trocar a senha: confere a atual, encerra os outros logins e devolve um novo", async () => {
    const ana = await conta("ana");
    const outro = (await entrar(app, { username: "ana", password: SENHA_FICTICIA })).json();
    const trocar = (currentPassword: string, newPassword: string) => pedir("POST", "/auth/me/password", ana, { currentPassword, newPassword });
    assert.equal((await trocar("errada", "senha nova 1")).statusCode, 403);
    assert.equal((await trocar(SENHA_FICTICIA, "curta")).statusCode, 400);
    const r = await trocar(SENHA_FICTICIA, "senha nova 1");
    assert.equal(r.statusCode, 200, r.body);
    const renovar = (refreshToken: string) => app.inject({ method: "POST", url: "/auth/renovar", payload: { refreshToken } });
    assert.equal((await renovar(outro.refreshToken)).statusCode, 401);
    assert.equal((await renovar(r.json().refreshToken)).statusCode, 200);
    assert.equal((await entrar(app, { username: "ana", password: SENHA_FICTICIA })).statusCode, 401);
    assert.equal((await entrar(app, { username: "ana", password: "senha nova 1" })).statusCode, 200);
  });

  it("muitos erros no mesmo @ pausam o login dele, e só dele, por 5 minutos", async () => {
    await conta("ana");
    await conta("bia");
    // De outro endereço: a pausa não vale para onde a conta já entrou.
    const tentar = (username: string, password: string) => entrar(app, { username, password }, { remoteAddress: "203.0.113.9" });
    for (let i = 0; i < ERROS_POR_CONTA; i++) assert.equal((await tentar("ana", "errada")).statusCode, 401);
    const pausada = await tentar("ANA", SENHA_FICTICIA);
    assert.equal(pausada.statusCode, 429);
    assert.ok(Number(pausada.headers["retry-after"]) <= 300);
    assert.equal((await tentar("bia", SENHA_FICTICIA)).statusCode, 200);
    assert.equal((await entrar(app, { username: "ana", password: SENHA_FICTICIA })).statusCode, 200, "a dona entra de onde já entrava");
    for (let i = 0; i < ERROS_POR_CONTA; i++) assert.equal((await tentar("ana", "errada")).statusCode, 401);
    assert.equal((await tentar("ana", SENHA_FICTICIA)).statusCode, 429);
    relogio += 5 * 60_000;
    assert.equal((await tentar("ana", SENHA_FICTICIA)).statusCode, 200);
  });
});
