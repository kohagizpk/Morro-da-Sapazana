// 1.4.1 · Solicitações de amizade: /friends/requests e /friends.
// Contas fictícias, banco temporário e app.inject (sem abrir porta).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { PENDENTES_ENVIADOS_MAXIMO } from "../src/amizades.ts";
import { construirApp } from "../src/app.ts";
import { DESTINATARIO, DURACAO_TOKEN_SEGUNDOS, EMISSOR } from "../src/auth/token.ts";
import {
  agoraEmSegundos,
  alterarPerfil,
  bancoComMigracoes,
  CHAVE_TESTE,
  cadastrar,
  contarMigracoesAplicadas,
  criarPastaTemporaria,
  entrar,
  montarToken,
  type PastaTemporaria,
  SENHA_FICTICIA,
  totalDeMigracoes,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_PEDIDO = { erro: "Solicitação não encontrada." };
const ERRO_CONTA = { erro: "Conta não encontrada." };
const INICIO = Date.parse("2026-12-17T12:00:00.000Z");

interface Pessoa {
  id: string;
  username: string;
  displayName: string;
}
interface Pedido {
  id: string;
  createdAt: string;
  user: Pessoa;
}
interface Conta {
  id: string;
  bearer: string;
}

let temporaria: PastaTemporaria;
let app: FastifyInstance;
let relogio = INICIO;

function abrir(limiteSolicitacoesAmizade = LIMITE_FOLGADO) {
  return construirApp({
    caminhoBanco: temporaria.caminhoBanco,
    agora: () => relogio,
    chaveJwt: CHAVE_TESTE,
    limiteCadastro: LIMITE_FOLGADO,
    limiteLogin: LIMITE_FOLGADO,
    limiteSolicitacoesAmizade,
  });
}

function sqlite<T>(fazer: (banco: DatabaseSync) => T): T {
  const banco = new DatabaseSync(temporaria.caminhoBanco);
  try {
    banco.exec("PRAGMA foreign_keys = ON");
    return fazer(banco);
  } finally {
    banco.close();
  }
}

const linhas = () => sqlite((b) => b.prepare("SELECT * FROM friendships ORDER BY created_at, id").all());

async function login(username: string): Promise<Conta> {
  const r = await entrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(r.statusCode, 200);
  const corpo = r.json() as { accessToken: string; user: { id: string } };
  return { id: corpo.user.id, bearer: `Bearer ${corpo.accessToken}` };
}

async function conta(username: string): Promise<Conta> {
  assert.equal((await cadastrar(app, { username, password: SENHA_FICTICIA })).statusCode, 201);
  return login(username);
}

function pedir(c: Conta | null, corpo: unknown): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: "/friends/requests",
    headers: { "content-type": "application/json", ...(c ? { authorization: c.bearer } : {}) },
    payload: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

async function pedido(de: Conta, username: string): Promise<Pedido> {
  const r = await pedir(de, { username });
  assert.equal(r.statusCode, 201, r.body);
  return (r.json() as { request: Pedido }).request;
}

function agir(c: Conta | null, id: string, acao: string, corpo?: unknown): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: `/friends/requests/${id}/${acao}`,
    headers: c ? { authorization: c.bearer } : {},
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
}

function get(c: Conta | null, url: string): Promise<LightMyRequestResponse> {
  return app.inject({ method: "GET", url, headers: c ? { authorization: c.bearer } : {} });
}

async function pendentes(c: Conta): Promise<{ incoming: Pedido[]; outgoing: Pedido[] }> {
  const r = await get(c, "/friends/requests");
  assert.equal(r.statusCode, 200);
  return r.json();
}

async function amigos(c: Conta): Promise<{ id: string; since: string; user: Pessoa }[]> {
  const r = await get(c, "/friends");
  assert.equal(r.statusCode, 200);
  return (r.json() as { friends: { id: string; since: string; user: Pessoa }[] }).friends;
}

const pessoa = (c: Conta, username: string, displayName = username): Pessoa => ({ id: c.id, username, displayName });

describe("1.4.1 · Solicitações de amizade", () => {
  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    relogio = INICIO;
    app = await abrir();
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("1.4.6 · remoção, bloqueio e desbloqueio encerram o vínculo com autorização", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const caio = await conta("caio_teste");
    const chamar = (c: Conta, url: string, method: "POST" | "GET" = "POST", payload?: object) =>
      app.inject({ method, url, headers: { authorization: c.bearer }, payload });
    const primeiro = await pedido(ana, "bia_teste");
    assert.equal((await agir(bia, primeiro.id, "accept")).statusCode, 204);
    const dm = `/friends/${primeiro.id}/messages`;
    assert.equal((await chamar(ana, dm, "POST", { text: "Teste", clientMessageId: randomUUID() })).statusCode, 201);
    assert.equal((await chamar(caio, `/friends/${primeiro.id}/remove`)).statusCode, 404);
    assert.equal((await chamar(bia, `/friends/${primeiro.id}/remove`)).statusCode, 204);
    assert.equal((await chamar(ana, dm, "GET")).statusCode, 404);
    assert.deepEqual(sqlite((b) => b.prepare("SELECT id FROM direct_messages").all()), []);
    const novo = await pedido(ana, "bia_teste");
    assert.equal((await chamar(bia, `/friends/${novo.id}/block`)).statusCode, 204);
    assert.equal((await agir(bia, novo.id, "accept")).statusCode, 404);
    assert.equal((await pedir(ana, { username: "bia_teste" })).statusCode, 404);
    assert.equal((await pedir(bia, { username: "ana_teste" })).statusCode, 404);
    assert.deepEqual((await chamar(ana, "/friends/blocks", "GET")).json().blocked, []);
    assert.equal((await chamar(bia, "/friends/blocks", "GET")).json().blocked[0].id, ana.id);
    assert.equal((await chamar(caio, `/friends/blocks/${ana.id}/unblock`)).statusCode, 404);
    await app.close();
    app = await abrir();
    assert.equal((await pedir(ana, { username: "bia_teste" })).statusCode, 404);
    assert.equal((await chamar(bia, `/friends/blocks/${ana.id}/unblock`)).statusCode, 204);
    assert.deepEqual(await amigos(bia), []);
    await pedido(ana, "bia_teste");
  });

  it("1.4.3 · só a dupla aceita lê e escreve, mesmo conhecendo o id", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const caio = await conta("caio_teste");
    const { id } = await pedido(ana, "bia_teste");
    const url = `/friends/${id}/messages`;
    const payload = { text: "oi 🐸", clientMessageId: randomUUID() };
    const ler = (c: Conta) => app.inject({ method: "GET", url, headers: { authorization: c.bearer } });
    const enviar = (c: Conta) => app.inject({ method: "POST", url, headers: { authorization: c.bearer }, payload });
    assert.equal((await app.inject({ method: "GET", url })).statusCode, 401);
    assert.equal((await ler(ana)).statusCode, 404);
    assert.equal((await enviar(bia)).statusCode, 404);
    assert.equal((await agir(bia, id, "accept")).statusCode, 204);
    assert.equal((await enviar(ana)).statusCode, 201);
    assert.equal((await enviar(ana)).statusCode, 200);
    payload.text = "mudou";
    assert.equal((await enviar(ana)).statusCode, 409);
    assert.equal((await ler(caio)).statusCode, 404);
    assert.equal((await enviar(caio)).statusCode, 404);
    const headers = { authorization: bia.bearer };
    assert.equal((await app.inject({ method: "POST", url, headers, payload: { ...payload, author: ana.id } })).statusCode, 400);
    const mensagens = (await ler(bia)).json().messages;
    assert.equal(mensagens.length, 1);
    assert.equal(mensagens[0].author.id, ana.id);
    assert.equal(mensagens[0].text, "oi 🐸");
    assert.equal((await app.inject({ method: "GET", url: `/servers/${randomUUID()}/channels/${id}/messages`, headers })).statusCode, 404);
  });

  it("1.4.3 · paginação, isolamento entre duplas, retenção e exclusão da conta", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const caio = await conta("caio_teste");
    const { id } = await pedido(ana, "bia_teste");
    const outro = await pedido(ana, "caio_teste");
    assert.equal((await agir(bia, id, "accept")).statusCode, 204);
    assert.equal((await agir(caio, outro.id, "accept")).statusCode, 204);
    const headers = { authorization: ana.bearer };
    const url = `/friends/${id}/messages`;
    const ler = (rota: string) => app.inject({ method: "GET", url: rota, headers });
    const enviar = (text: string) => app.inject({ method: "POST", url, headers, payload: { text, clientMessageId: randomUUID() } });
    assert.equal((await enviar("primeira")).statusCode, 201);
    relogio += 1000;
    assert.equal((await enviar("segunda")).statusCode, 201);
    const pagina = (await ler(`${url}?limit=1`)).json();
    assert.equal(pagina.messages[0].text, "segunda");
    assert.equal((await ler(`${url}?before=${pagina.nextCursor}`)).json().messages[0].text, "primeira");
    const outra = `/friends/${outro.id}/messages`;
    assert.deepEqual((await ler(outra)).json().messages, []);
    assert.equal((await ler(`${outra}?before=${pagina.nextCursor}`)).statusCode, 400);
    relogio = INICIO + 30 * 86_400_000;
    assert.equal((await ler(url)).json().messages.length, 1);
    await app.close();
    app = await abrir();
    await app.ready();
    const total = () => sqlite((b) => b.prepare("SELECT * FROM direct_messages").all().length);
    assert.equal(total(), 1);
    sqlite((b) => b.prepare("DELETE FROM users WHERE id = ?").run(bia.id));
    assert.equal(total(), 0);
    assert.equal((await ler(url)).statusCode, 404);
  });

  it("1.4.3 · migração 0007 preserva a amizade aceita e inicia a conversa vazia", async () => {
    await app.close();
    await temporaria.remover();
    temporaria = await criarPastaTemporaria();
    const id = randomUUID();
    const contas = ["ana_antiga", "bia_antiga"].map((username) => ({
      id: randomUUID(), username, createdAt: new Date(INICIO).toISOString(),
    }));
    await bancoComMigracoes(temporaria.caminhoBanco, 7, contas);
    sqlite((b) => {
      b.exec("UPDATE users SET display_name = username");
      b.prepare("INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, accepted_at) VALUES (?, ?, ?, 'accepted', ?, ?)")
        .run(id, contas[0].id, contas[1].id, contas[0].createdAt, contas[1].createdAt);
    });
    app = await abrir();
    const ana = await login("ana_antiga");
    assert.equal((await amigos(ana))[0].id, id);
    const r = await app.inject({ method: "GET", url: `/friends/${id}/messages`, headers: { authorization: ana.bearer } });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), { messages: [], nextCursor: null });
  });

  it("migração 0006 sobre um banco da 0005 com dados preserva tudo e continua após reabrir", async () => {
    await app.close();
    await temporaria.remover();
    temporaria = await criarPastaTemporaria();
    const id = randomUUID();
    await bancoComMigracoes(temporaria.caminhoBanco, 6, [{ id, username: "ana_antiga", createdAt: "2026-12-01T10:00:00.000Z" }]);
    sqlite((b) => {
      b.prepare("INSERT INTO servers (id, name, owner_id, created_at) VALUES (?, 'Antigo', ?, '2026-12-01T10:00:00.000Z')").run(id, id);
      b.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(id, id);
    });
    app = await abrir();
    assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), totalDeMigracoes());
    const ana = await login("ana_antiga");
    assert.deepEqual(await pendentes(ana), { incoming: [], outgoing: [] });
    assert.deepEqual(await amigos(ana), []);
    const bia = await conta("bia_teste");
    const p = await pedido(ana, "bia_teste");
    assert.equal(sqlite((b) => (b.prepare("SELECT count(*) AS n FROM server_members").get() as { n: number }).n), 1);

    // Reabrir não reaplica a migração e mantém o pedido.
    await app.close();
    app = await abrir();
    assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), totalDeMigracoes());
    assert.deepEqual((await pendentes(await login("bia_teste"))).incoming.map((x) => x.id), [p.id]);
    const indices = sqlite((b) =>
      b.prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'friendships' AND type = 'index'").all(),
    ).map((l) => l.name);
    assert.ok(indices.includes("friendships_pair_unique"));
    assert.ok(bia.id);
  });

  it("Ana pede, Bia aceita; Caio não vê nem altera; respostas mínimas", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const caio = await conta("caio_teste");

    const r = await pedir(ana, { username: "bia_teste" });
    assert.equal(r.statusCode, 201);
    assert.equal(r.headers["cache-control"], "no-store");
    const p = (r.json() as { request: Pedido }).request;
    assert.deepEqual(r.json(), { request: { id: p.id, createdAt: new Date(INICIO).toISOString(), user: pessoa(bia, "bia_teste") } });

    assert.deepEqual(await pendentes(ana), { incoming: [], outgoing: [p] });
    assert.deepEqual(await pendentes(bia), {
      incoming: [{ id: p.id, createdAt: p.createdAt, user: pessoa(ana, "ana_teste") }],
      outgoing: [],
    });
    assert.deepEqual(await pendentes(caio), { incoming: [], outgoing: [] });
    assert.deepEqual(await amigos(ana), [], "pendente não é amizade");
    assert.deepEqual(await amigos(bia), []);

    // Ninguém além da pessoa certa age, e o 404 é sempre o mesmo.
    for (const [c, acao] of [
      [caio, "accept"],
      [caio, "decline"],
      [caio, "cancel"],
      [ana, "accept"],
      [ana, "decline"],
      [bia, "cancel"],
    ] as const) {
      const x = await agir(c, p.id, acao);
      assert.equal(x.statusCode, 404, `${acao}`);
      assert.deepEqual(x.json(), ERRO_PEDIDO);
    }

    relogio += 5_000;
    const aceito = await agir(bia, p.id, "accept");
    assert.equal(aceito.statusCode, 204);
    assert.equal(aceito.body, "");
    const desde = new Date(INICIO + 5_000).toISOString();
    assert.deepEqual(await amigos(ana), [{ id: p.id, since: desde, user: pessoa(bia, "bia_teste") }]);
    assert.deepEqual(await amigos(bia), [{ id: p.id, since: desde, user: pessoa(ana, "ana_teste") }]);
    assert.deepEqual(await pendentes(ana), { incoming: [], outgoing: [] });
    assert.deepEqual(await amigos(caio), []);

    // Amizade aceita nunca muda por estas rotas.
    for (const [c, acao] of [
      [bia, "accept"],
      [bia, "decline"],
      [ana, "cancel"],
      [caio, "accept"],
    ] as const) {
      assert.equal((await agir(c, p.id, acao)).statusCode, 404);
    }
    assert.equal((await amigos(ana)).length, 1);
    const [linha] = linhas() as { requester_id: string; addressee_id: string; status: string }[];
    assert.deepEqual([linha.requester_id, linha.addressee_id, linha.status], [ana.id, bia.id, "accepted"]);

    // Já são amigas: 409 nos dois sentidos.
    assert.equal((await pedir(ana, { username: "bia_teste" })).statusCode, 409);
    assert.equal((await pedir(bia, { username: "ana_teste" })).statusCode, 409);
  });

  it("amizade sem servidor em comum e listas em ordem determinística", async () => {
    const ana = await conta("ana_teste");
    const zeca = await conta("zeca_teste");
    const bia = await conta("bia_teste");
    const duda = await conta("duda_teste");
    const ema = await conta("ema_teste");
    // Recebidas: duas no mesmo instante (desempate pelo id) e uma depois.
    relogio = INICIO + 1_000;
    const pZ = await pedido(zeca, "ana_teste");
    const pB = await pedido(bia, "ana_teste");
    relogio = INICIO;
    const pD = await pedido(duda, "ana_teste");
    relogio = INICIO + 2_000;
    const pE = await pedido(ana, "ema_teste");
    const lista = await pendentes(ana);
    const iguais = [pZ, pB].sort((x, y) => (x.id < y.id ? -1 : 1)).map((x) => x.id);
    assert.deepEqual(lista.incoming.map((x) => x.id), [pD.id, ...iguais]);
    assert.deepEqual(lista.outgoing.map((x) => x.id), [pE.id]);

    for (const [c, p] of [
      [zeca, pZ],
      [bia, pB],
      [duda, pD],
    ] as const) {
      assert.ok(c.id);
      assert.equal((await agir(ana, p.id, "accept", {})).statusCode, 204);
    }
    assert.equal((await agir(ema, pE.id, "accept")).statusCode, 204);
    assert.deepEqual(
      (await amigos(ana)).map((a) => a.user.username),
      ["bia_teste", "duda_teste", "ema_teste", "zeca_teste"],
    );
    assert.equal(sqlite((b) => (b.prepare("SELECT count(*) AS n FROM server_members").get() as { n: number }).n), 0);
  });

  it("trocar o @ mostra o nome atual; um @ reaproveitado não herda pedidos nem amizades", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const caio = await conta("caio_teste");
    const p = await pedido(ana, "bia_teste");
    await pedido(caio, "bia_teste");
    assert.equal((await agir(bia, p.id, "accept")).statusCode, 204);

    const troca = await alterarPerfil(app, bia.bearer, { username: "bia_nova", displayName: "Bia 🐸" });
    assert.equal(troca.statusCode, 200);
    assert.deepEqual((await amigos(ana))[0].user, pessoa(bia, "bia_nova", "Bia 🐸"));
    assert.deepEqual((await pendentes(caio)).outgoing[0].user, pessoa(bia, "bia_nova", "Bia 🐸"));
    // O @ antigo já não aponta para ninguém.
    assert.deepEqual((await pedir(ana, { username: "bia_teste" })).json(), ERRO_CONTA);

    // Conta nova com o @ antigo começa vazia, e o pedido novo vai para ela.
    const outra = await conta("bia_teste");
    assert.deepEqual(await pendentes(outra), { incoming: [], outgoing: [] });
    assert.deepEqual(await amigos(outra), []);
    const novo = await pedido(ana, "bia_teste");
    assert.equal(novo.user.id, outra.id);
    assert.notEqual(novo.user.id, bia.id);
    assert.equal((await amigos(bia)).length, 1, "a Bia original continua amiga da Ana");
  });

  it("excluir a conta apaga os vínculos nos dois sentidos", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const caio = await conta("caio_teste");
    const duda = await conta("duda_teste");
    const apagar = (c: Conta) =>
      app.inject({
        method: "POST",
        url: "/auth/me/delete",
        headers: { authorization: c.bearer },
        payload: { password: SENHA_FICTICIA, confirmation: "EXCLUIR" },
      });
    // Ana: amiga da Bia (Ana pediu), pedido enviado à Caio, pedido recebido da Duda.
    const p = await pedido(ana, "bia_teste");
    await agir(bia, p.id, "accept");
    await pedido(ana, "caio_teste");
    await pedido(duda, "ana_teste");
    assert.equal(linhas().length, 3);

    assert.equal((await apagar(ana)).statusCode, 204);
    assert.equal(linhas().length, 0);
    assert.deepEqual(await amigos(bia), []);
    assert.deepEqual(await pendentes(caio), { incoming: [], outgoing: [] });
    assert.deepEqual(await pendentes(duda), { incoming: [], outgoing: [] });

    // Agora quem sai é a destinatária.
    const q = await pedido(caio, "bia_teste");
    await agir(bia, q.id, "accept");
    await pedido(duda, "bia_teste");
    assert.equal((await apagar(bia)).statusCode, 204);
    assert.equal(linhas().length, 0);
    assert.deepEqual(await amigos(caio), []);
    assert.deepEqual(await pendentes(duda), { incoming: [], outgoing: [] });
  });

  it("o banco recusa vínculo consigo, par repetido em qualquer direção, conta inexistente e estado inválido", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    await pedido(ana, "bia_teste");
    const inserir = (de: string, para: string, status = "pending", aceito: string | null = null) =>
      sqlite((b) =>
        b
          .prepare("INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, accepted_at) VALUES (?, ?, ?, ?, '2026-12-17', ?)")
          .run(randomUUID(), de, para, status, aceito),
      );
    assert.throws(() => inserir(ana.id, ana.id), /CHECK constraint failed/);
    assert.throws(() => inserir(ana.id, bia.id), /UNIQUE constraint failed/);
    assert.throws(() => inserir(bia.id, ana.id), /UNIQUE constraint failed/);
    assert.throws(() => inserir(ana.id, randomUUID()), /FOREIGN KEY constraint failed/);
    const caio = await conta("caio_teste");
    assert.throws(() => inserir(ana.id, caio.id, "accepted"), /CHECK constraint failed/);
    assert.throws(() => inserir(ana.id, caio.id, "blocked"), /CHECK constraint failed/);
    assert.throws(() => inserir(ana.id, caio.id, "pending", "2026-12-17"), /CHECK constraint failed/);
    assert.equal(linhas().length, 1);
  });

  it("duplicata e pedido inverso dão 409 sem aceite automático; recusa e cancelamento permitem pedir de novo", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const p = await pedido(ana, "bia_teste");
    const dup = await pedir(ana, { username: "BIA_TESTE" });
    assert.equal(dup.statusCode, 409);
    assert.match((dup.json() as { erro: string }).erro, /já enviou/);
    const inverso = await pedir(bia, { username: "ana_teste" });
    assert.equal(inverso.statusCode, 409);
    assert.match((inverso.json() as { erro: string }).erro, /Aceite ou recuse/);
    assert.deepEqual(await amigos(bia), [], "o pedido inverso não aceita sozinho");
    assert.equal(linhas().length, 1);

    // Recusa apaga; qualquer uma pode pedir de novo.
    assert.equal((await agir(bia, p.id, "decline")).statusCode, 204);
    assert.equal(linhas().length, 0);
    assert.equal((await agir(bia, p.id, "accept")).statusCode, 404, "recusado não volta");
    const q = await pedido(bia, "ana_teste");
    assert.equal(q.user.id, ana.id);

    // Cancelamento apaga; o novo pedido preserva o novo remetente.
    assert.equal((await agir(bia, q.id, "cancel", {})).statusCode, 204);
    assert.equal((await agir(ana, q.id, "accept")).statusCode, 404, "cancelado não pode ser aceito");
    const r = await pedido(ana, "bia_teste");
    assert.notEqual(r.id, p.id);
    const [linha] = linhas() as { requester_id: string }[];
    assert.equal(linha.requester_id, ana.id);
  });

  it("corridas: aceitar contra cancelar e pedidos cruzados têm um só vencedor", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    for (let rodada = 0; rodada < 5; rodada++) {
      const p = await pedido(ana, "bia_teste");
      const [aceitar, cancelar] = await Promise.all([agir(bia, p.id, "accept"), agir(ana, p.id, "cancel")]);
      const codigos = [aceitar.statusCode, cancelar.statusCode].sort();
      assert.deepEqual(codigos, [204, 404]);
      const restantes = linhas() as { status: string }[];
      if (aceitar.statusCode === 204) {
        assert.deepEqual(restantes.map((l) => l.status), ["accepted"]);
        sqlite((b) => b.exec("DELETE FROM friendships"));
      } else {
        assert.equal(restantes.length, 0);
      }
    }

    // Pedidos cruzados ao mesmo tempo: um 201 e um 409, uma única linha.
    const cruzados = await Promise.all([pedir(ana, { username: "bia_teste" }), pedir(bia, { username: "ana_teste" })]);
    assert.deepEqual(cruzados.map((r) => r.statusCode).sort(), [201, 409]);
    assert.equal(linhas().length, 1);

    // Vários aceites simultâneos: um 204, o resto 404.
    const [{ id }] = linhas() as { id: string }[];
    const destinataria = (linhas() as { addressee_id: string }[])[0].addressee_id === ana.id ? ana : bia;
    const varios = await Promise.all([1, 2, 3].map(() => agir(destinataria, id, "accept")));
    assert.deepEqual(varios.map((r) => r.statusCode).sort(), [204, 404, 404]);
  });

  it("conta inexistente, para si mesma, formato e campos inválidos", async () => {
    const ana = await conta("ana_teste");
    await conta("kai_teste");
    const inexistente = await pedir(ana, { username: "ninguem_aqui" });
    assert.equal(inexistente.statusCode, 404);
    assert.deepEqual(inexistente.json(), ERRO_CONTA);
    assert.equal((await pedir(ana, { username: "ana_teste" })).statusCode, 400);
    assert.equal((await pedir(ana, { username: "  Ana_Teste " })).statusCode, 400, "mesma normalização do login");

    for (const corpo of [
      { username: "@kai_teste" },
      { username: "\u212Aai_teste" }, // K do símbolo Kelvin: não vira "k"
      { username: "kai_té" },
      { username: "ka" },
      { username: "k".repeat(33) },
      { username: "kai teste" },
      { username: 7 },
      { username: null },
      { username: "kai_teste", extra: 1 },
      { username: "kai_teste", requesterId: ana.id },
      { id: randomUUID() },
      {},
      [],
      ["kai_teste"],
      "kai_teste",
    ]) {
      const r = await pedir(ana, JSON.stringify(corpo));
      assert.equal(r.statusCode, 400, JSON.stringify(corpo));
    }
    assert.equal((await pedir(ana, "{quebrado")).statusCode, 400);
    const textoPuro = await app.inject({
      method: "POST",
      url: "/friends/requests",
      headers: { authorization: ana.bearer, "content-type": "text/plain" },
      payload: "kai_teste",
    });
    assert.equal(textoPuro.statusCode, 415);
    assert.equal((await pedir(ana, { username: "x".repeat(5000) })).statusCode, 413);
    assert.equal(linhas().length, 0);
    // O @ exato em maiúsculas é aceito (normalização do login).
    assert.equal((await pedir(ana, { username: "KAI_TESTE" })).statusCode, 201);

    // Identificadores e corpos das ações.
    const [{ id }] = linhas() as { id: string }[];
    for (const ruim of ["abc", id.toUpperCase(), `${id}0`]) {
      assert.deepEqual((await agir(ana, ruim, "cancel")).json(), { erro: "Identificador inválido." });
    }
    assert.deepEqual((await agir(ana, randomUUID(), "cancel")).json(), ERRO_PEDIDO);
    for (const corpo of [{ x: 1 }, { id }, [1]]) {
      assert.equal((await agir(ana, id, "cancel", corpo)).statusCode, 400, JSON.stringify(corpo));
    }
    assert.equal((await app.inject({ method: "POST", url: `/friends/requests/${id}/remove`, headers: { authorization: ana.bearer } })).statusCode, 404);
    assert.equal((await app.inject({ method: "GET", url: "/friends/requests/kai_teste", headers: { authorization: ana.bearer } })).statusCode, 404);
    assert.equal(linhas().length, 1, "nada mudou com pedidos inválidos");
  });

  it("JSON null não aceita, recusa ou cancela uma solicitação pendente", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const { id } = await pedido(ana, "bia_teste");
    for (const acao of ["accept", "decline", "cancel"]) {
      const autor = acao === "cancel" ? ana : bia;
      const r = await app.inject({
        method: "POST",
        url: `/friends/requests/${id}/${acao}`,
        headers: { authorization: autor.bearer, "content-type": "application/json" },
        payload: "null",
      });
      assert.equal(r.statusCode, 400, acao);
    }
    assert.deepEqual((await pendentes(bia)).incoming.map((p) => p.id), [id]);
  });

  it("sessão ausente, adulterada, vencida ou de conta apagada recebe 401 antes do corpo", async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    const p = await pedido(ana, "bia_teste");
    const vencido = montarToken({
      sub: bia.id,
      iss: EMISSOR,
      aud: DESTINATARIO,
      iat: agoraEmSegundos() - DURACAO_TOKEN_SEGUNDOS - 10,
      exp: agoraEmSegundos() - 10,
    });
    const apagado = montarToken({ sub: randomUUID(), iss: EMISSOR, aud: DESTINATARIO, iat: agoraEmSegundos(), exp: agoraEmSegundos() + 60 });
    for (const c of [
      null,
      { id: "", bearer: `Bearer ${vencido}` },
      { id: "", bearer: `Bearer ${apagado}` },
      { id: "", bearer: `${bia.bearer}x` },
      { id: "", bearer: "Basic abc" },
    ]) {
      const respostas = [
        await pedir(c, { campo: "ruim" }),
        await get(c, "/friends/requests"),
        await get(c, "/friends"),
        ...(await Promise.all(["accept", "decline", "cancel"].map((a) => agir(c, "nao-uuid", a, { x: 1 })))),
      ];
      for (const r of respostas) {
        assert.equal(r.statusCode, 401);
        assert.equal(r.headers["www-authenticate"], "Bearer");
        assert.deepEqual(r.json(), { erro: "Sessão inválida ou expirada." });
      }
    }
    assert.deepEqual((linhas() as { id: string; status: string }[]).map((l) => [l.id, l.status]), [[p.id, "pending"]]);
  });

  it("limite de tentativas por conta conta @ inexistente, responde 429 com Retry-After e não afeta outra conta", async () => {
    await app.close();
    app = await abrir({ maximo: 3, janelaMs: 60 * 60 * 1000 });
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    await conta("caio_teste");
    assert.equal((await pedir(ana, { username: "nao_existe_1" })).statusCode, 404);
    assert.equal((await pedir(ana, { username: "@invalido" })).statusCode, 400);
    assert.equal((await pedir(ana, { username: "bia_teste" })).statusCode, 201);
    const bloqueado = await pedir(ana, { username: "caio_teste" });
    assert.equal(bloqueado.statusCode, 429);
    assert.match(String(bloqueado.headers["retry-after"]), /^\d+$/);
    assert.match((bloqueado.json() as { erro: string }).erro, /solicitação de amizade/);
    assert.equal((await get(ana, "/friends/requests")).statusCode, 200, "leitura não conta");
    assert.equal((await pedir(bia, { username: "caio_teste" })).statusCode, 201, "outra conta segue livre");
    assert.equal(linhas().length, 2);
  });

  it(`teto de ${PENDENTES_ENVIADOS_MAXIMO} pendentes enviados; recebidos e aceitos não contam`, async () => {
    const ana = await conta("ana_teste");
    const bia = await conta("bia_teste");
    sqlite((b) => {
      const usuario = b.prepare("INSERT INTO users (id, username, password_hash, created_at, display_name) VALUES (?, ?, 'x', '2026-12-17', ?)");
      const vinculo = b.prepare("INSERT INTO friendships (id, requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, 'pending', '2026-12-17')");
      for (let n = 0; n < PENDENTES_ENVIADOS_MAXIMO + 1; n++) {
        const id = randomUUID();
        usuario.run(id, `ficticio_${n}`, `Fictício ${n}`);
        // Os 100 primeiros: pedidos da Ana. O último: pedido recebido por ela.
        if (n < PENDENTES_ENVIADOS_MAXIMO) vinculo.run(randomUUID(), ana.id, id);
        else vinculo.run(randomUUID(), id, ana.id);
      }
    });
    const cheio = await pedir(ana, { username: "bia_teste" });
    assert.equal(cheio.statusCode, 403);
    assert.deepEqual(cheio.json(), { erro: `Limite de ${PENDENTES_ENVIADOS_MAXIMO} solicitações pendentes enviadas.` });
    assert.equal((await pedir(ana, { username: "ficticio_3" })).statusCode, 409, "conflito vem antes do teto");
    // Bia pode pedir para Ana mesmo assim (só os enviados contam).
    const daBia = await pedido(bia, "ana_teste");
    assert.equal((await agir(ana, daBia.id, "accept")).statusCode, 204);
    const lista = await pendentes(ana);
    assert.equal(lista.outgoing.length, PENDENTES_ENVIADOS_MAXIMO);
    assert.equal(lista.incoming.length, 1);
    // Cancelar um libera uma vaga.
    assert.equal((await agir(ana, lista.outgoing[0].id, "cancel")).statusCode, 204);
    assert.equal((await pedir(ana, { username: lista.outgoing[0].user.username })).statusCode, 201);
  });

  it("falha do banco vira 500, nunca 409, sem expor nomes, tabelas ou token", async () => {
    const ana = await conta("ana_teste");
    await conta("bia_teste");
    const erros: string[] = [];
    const original = console.error;
    console.error = (...partes: unknown[]) => erros.push(partes.join(" "));
    try {
      sqlite((b) => b.exec("ALTER TABLE friendships RENAME TO fora_do_lugar"));
      for (const r of [await pedir(ana, { username: "bia_teste" }), await get(ana, "/friends"), await agir(ana, randomUUID(), "accept")]) {
        assert.equal(r.statusCode, 500);
        assert.ok(!r.body.includes("bia_teste") && !r.body.includes("friendships"));
      }
    } finally {
      console.error = original;
      sqlite((b) => b.exec("ALTER TABLE fora_do_lugar RENAME TO friendships"));
    }
    assert.ok(erros.length > 0 && erros.every((e) => !e.includes("bia_teste") && !e.includes("Bearer")));
    assert.equal((await pedir(ana, { username: "bia_teste" })).statusCode, 201);
  });
});
