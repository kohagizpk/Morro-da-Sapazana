// 1.3.1 · Canais de texto: GET e POST /servers/:serverId/channels.
// Contas fictícias, banco temporário e app.inject (sem abrir porta).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import { DESTINATARIO, DURACAO_TOKEN_SEGUNDOS, EMISSOR } from "../src/auth/token.ts";
import {
  agoraEmSegundos,
  bancoComMigracoes,
  cadastrar,
  CHAVE_TESTE,
  contarMigracoesAplicadas,
  criarPastaTemporaria,
  criarServidor,
  entrar,
  montarToken,
  SENHA_FICTICIA,
  totalDeMigracoes,
  type PastaTemporaria,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_SESSAO = { erro: "Sessão inválida ou expirada." };
const ERRO_NAO_ENCONTRADO = { erro: "Servidor não encontrado." };
const ERRO_ID = { erro: "Identificador inválido." };
const ERRO_REPETIDO = { erro: "Já existe um canal com esse nome neste servidor." };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const INEXISTENTE = "00000000-0000-4000-8000-000000000000";

interface Canal {
  id: string;
  serverId: string;
  name: string;
  kind: "text" | "voice";
  createdAt: string;
}
interface Conta {
  id: string;
  bearer: string;
}

let temporaria: PastaTemporaria;

function abrir(agora?: () => number): Promise<FastifyInstance> {
  return construirApp({
    caminhoBanco: temporaria.caminhoBanco,
    agora,
    chaveJwt: CHAVE_TESTE,
    limiteCadastro: LIMITE_FOLGADO,
    limiteLogin: LIMITE_FOLGADO,
    limiteGeracaoConvites: LIMITE_FOLGADO,
    limiteEntradaConvite: LIMITE_FOLGADO,
  });
}

function consultar(sql: string, ...valores: string[]): Record<string, unknown>[] {
  const banco = new DatabaseSync(temporaria.caminhoBanco);
  try {
    return banco
      .prepare(sql)
      .all(...valores)
      .map((linha) => ({ ...linha }));
  } finally {
    banco.close();
  }
}

function executar(sql: string, ...valores: string[]): void {
  const banco = new DatabaseSync(temporaria.caminhoBanco);
  try {
    banco.exec("PRAGMA foreign_keys = ON");
    banco.prepare(sql).run(...valores);
  } finally {
    banco.close();
  }
}

// corpo em texto vai como veio (JSON quebrado, Unicode inválido).
function criarCanal(
  app: FastifyInstance,
  bearer: string | undefined,
  serverId: string,
  corpo: unknown,
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (bearer !== undefined) headers.authorization = bearer;
  return app.inject({
    method: "POST",
    url: `/servers/${serverId}/channels`,
    headers,
    payload: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

function listarCanais(
  app: FastifyInstance,
  bearer: string | undefined,
  serverId: string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url: `/servers/${serverId}/channels`,
    headers: bearer === undefined ? {} : { authorization: bearer },
  });
}

async function entrarComo(app: FastifyInstance, username: string): Promise<string> {
  const login = await entrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(login.statusCode, 200, login.body);
  return `Bearer ${(login.json() as { accessToken: string }).accessToken}`;
}

async function criarConta(app: FastifyInstance, username: string): Promise<Conta> {
  const r = await cadastrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(r.statusCode, 201, r.body);
  return { id: (r.json() as { user: { id: string } }).user.id, bearer: await entrarComo(app, username) };
}

async function novoServidor(app: FastifyInstance, bearer: string, name: string): Promise<string> {
  const r = await criarServidor(app, bearer, { name });
  assert.equal(r.statusCode, 201, r.body);
  return (r.json() as { server: { id: string } }).server.id;
}

// Entra pelo fluxo real de convite.
async function convidar(app: FastifyInstance, dona: Conta, serverId: string, membro: Conta): Promise<void> {
  const convite = await app.inject({
    method: "POST",
    url: `/servers/${serverId}/invites`,
    headers: { authorization: dona.bearer },
  });
  assert.equal(convite.statusCode, 201, convite.body);
  const { code } = (convite.json() as { invite: { code: string } }).invite;
  const aceite = await app.inject({
    method: "POST",
    url: "/invites/accept",
    headers: { authorization: membro.bearer, "content-type": "application/json" },
    payload: JSON.stringify({ code }),
  });
  assert.equal(aceite.statusCode, 200, aceite.body);
}

async function novoCanal(app: FastifyInstance, bearer: string, serverId: string, name: string): Promise<Canal> {
  const r = await criarCanal(app, bearer, serverId, { name });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.headers["cache-control"], "no-store");
  const corpo = r.json() as { channel: Canal };
  assert.deepEqual(Object.keys(corpo), ["channel"]);
  assert.deepEqual(Object.keys(corpo.channel), ["id", "serverId", "name", "kind", "createdAt"]);
  assert.equal(corpo.channel.kind, "text");
  return corpo.channel;
}

async function canais(app: FastifyInstance, bearer: string, serverId: string): Promise<Canal[]> {
  const r = await listarCanais(app, bearer, serverId);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.headers["cache-control"], "no-store");
  const corpo = r.json() as { channels: Canal[] };
  assert.deepEqual(Object.keys(corpo), ["channels"]);
  return corpo.channels;
}

function totalDeCanais(): number {
  return Number(consultar("SELECT COUNT(*) AS total FROM server_channels")[0]?.total);
}

function assertResposta(r: LightMyRequestResponse, status: number, corpo: unknown, contexto: string): void {
  assert.equal(r.statusCode, status, `${contexto}: ${r.body}`);
  assert.deepEqual(r.json(), corpo, contexto);
}

beforeEach(async () => {
  temporaria = await criarPastaTemporaria();
});

afterEach(async () => {
  await temporaria.remover();
});

describe("canais: migração e persistência", () => {
  it("banco da 1.2.4 ganha a tabela de canais sem perder contas, servidores, vínculos e convites", async () => {
    const dona = { id: randomUUID(), username: "dona_antiga", createdAt: "2026-12-01T10:00:00.000Z" };
    const amiga = { id: randomUUID(), username: "amiga_antiga", createdAt: "2026-12-01T10:05:00.000Z" };
    await bancoComMigracoes(temporaria.caminhoBanco, 4, [dona, amiga]);
    const serverId = randomUUID();
    const inviteId = randomUUID();
    executar(
      "INSERT INTO servers (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)",
      serverId,
      "Antigo",
      dona.id,
      "2026-12-02T10:00:00.000Z",
    );
    executar("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", serverId, dona.id);
    executar("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", serverId, amiga.id);
    executar(
      "INSERT INTO server_invites (id, server_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      inviteId,
      serverId,
      "a".repeat(64),
      "2026-12-02T10:00:00.000Z",
      "2026-12-03T10:00:00.000Z",
    );
    const antes = {
      contas: consultar("SELECT id, username, created_at FROM users ORDER BY id"),
      servidores: consultar("SELECT * FROM servers"),
      vinculos: consultar("SELECT server_id, user_id FROM server_members ORDER BY user_id"),
      convites: consultar("SELECT id, server_id, code_hash, created_at, expires_at, revoked_at FROM server_invites"),
    };

    const app = await abrir(() => Date.parse("2026-12-02T12:00:00.000Z"));
    try {
      assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), totalDeMigracoes());
      assert.deepEqual(
        {
          contas: consultar("SELECT id, username, created_at FROM users ORDER BY id"),
          servidores: consultar("SELECT * FROM servers"),
          vinculos: consultar("SELECT server_id, user_id FROM server_members ORDER BY user_id"),
          convites: consultar("SELECT id, server_id, code_hash, created_at, expires_at, revoked_at FROM server_invites"),
        },
        antes,
      );
      const colunas = consultar("PRAGMA table_info(server_channels)").map((c) => c.name);
      assert.deepEqual(colunas, ["id", "server_id", "name", "created_at", "kind"]);
      // Servidor antigo começa sem canais, para a dona e para a amiga.
      assert.deepEqual(await canais(app, await entrarComo(app, "dona_antiga"), serverId), []);
      assert.deepEqual(await canais(app, await entrarComo(app, "amiga_antiga"), serverId), []);
    } finally {
      await app.close();
    }
  });

  it("canais continuam depois de fechar e reabrir", async () => {
    let app = await abrir();
    const dona = await criarConta(app, "dona");
    const serverId = await novoServidor(app, dona.bearer, "Persistente");
    const geral = await novoCanal(app, dona.bearer, serverId, "geral");
    await app.close();

    app = await abrir();
    try {
      const bearer = await entrarComo(app, "dona");
      assert.deepEqual(await canais(app, bearer, serverId), [geral]);
      // O índice único também sobrevive.
      assertResposta(
        await criarCanal(app, bearer, serverId, { name: "geral" }),
        409,
        ERRO_REPETIDO,
        "repetido após reabrir",
      );
    } finally {
      await app.close();
    }
  });
});

describe("canais: criar e listar", () => {
  let app: FastifyInstance;
  let dona: Conta;
  let membro: Conta;
  let terceiro: Conta;
  let serverId: string;

  beforeEach(async () => {
    app = await abrir();
    dona = await criarConta(app, "dona");
    membro = await criarConta(app, "membro");
    terceiro = await criarConta(app, "terceiro");
    serverId = await novoServidor(app, dona.bearer, "Morro");
    await convidar(app, dona, serverId, membro);
  });

  afterEach(async () => {
    await app.close();
  });

  it("servidor novo começa sem canais; o dono cria e todos os membros veem", async () => {
    assert.deepEqual(await canais(app, dona.bearer, serverId), []);
    const antes = Date.now();
    const geral = await novoCanal(app, dona.bearer, serverId, "geral");
    assert.match(geral.id, UUID);
    assert.equal(geral.serverId, serverId);
    assert.equal(geral.name, "geral");
    assert.match(geral.createdAt, ISO_UTC);
    assert.ok(Date.parse(geral.createdAt) >= antes - 1000 && Date.parse(geral.createdAt) <= Date.now() + 1000);
    assert.deepEqual(await canais(app, dona.bearer, serverId), [geral]);
    assert.deepEqual(await canais(app, membro.bearer, serverId), [geral]);
    assert.deepEqual(consultar("SELECT id, server_id, name, created_at FROM server_channels"), [
      { id: geral.id, server_id: serverId, name: "geral", created_at: geral.createdAt },
    ]);
  });

  it("membro, terceiro e servidor inexistente: o mesmo 404, sem revelar nada", async () => {
    await novoCanal(app, dona.bearer, serverId, "geral");
    // Membro lista, mas não cria, nem com nome novo nem com nome repetido.
    assertResposta(
      await criarCanal(app, membro.bearer, serverId, { name: "novo" }),
      404,
      ERRO_NAO_ENCONTRADO,
      "membro cria",
    );
    assertResposta(
      await criarCanal(app, membro.bearer, serverId, { name: "geral" }),
      404,
      ERRO_NAO_ENCONTRADO,
      "membro repete",
    );
    // Terceiro não lista nem cria.
    assertResposta(await listarCanais(app, terceiro.bearer, serverId), 404, ERRO_NAO_ENCONTRADO, "terceiro lista");
    assertResposta(
      await criarCanal(app, terceiro.bearer, serverId, { name: "geral" }),
      404,
      ERRO_NAO_ENCONTRADO,
      "terceiro repete",
    );
    assertResposta(
      await criarCanal(app, terceiro.bearer, serverId, { name: "novo" }),
      404,
      ERRO_NAO_ENCONTRADO,
      "terceiro cria",
    );
    // Servidor inexistente responde igual.
    assertResposta(await listarCanais(app, dona.bearer, INEXISTENTE), 404, ERRO_NAO_ENCONTRADO, "inexistente lista");
    assertResposta(
      await criarCanal(app, dona.bearer, INEXISTENTE, { name: "geral" }),
      404,
      ERRO_NAO_ENCONTRADO,
      "inexistente cria",
    );
    assert.equal(totalDeCanais(), 1);
  });

  it("dois servidores: isolamento e mesmo nome permitido em servidores distintos", async () => {
    const outro = await novoServidor(app, terceiro.bearer, "Outro");
    const deMorro = await novoCanal(app, dona.bearer, serverId, "geral");
    const deOutro = await novoCanal(app, terceiro.bearer, outro, "geral");
    assert.notEqual(deMorro.id, deOutro.id);
    assert.deepEqual(await canais(app, dona.bearer, serverId), [deMorro]);
    assert.deepEqual(await canais(app, terceiro.bearer, outro), [deOutro]);
    // Dono de um servidor não cria no outro.
    assertResposta(
      await criarCanal(app, dona.bearer, outro, { name: "intruso" }),
      404,
      ERRO_NAO_ENCONTRADO,
      "dona no outro",
    );
    assertResposta(await listarCanais(app, membro.bearer, outro), 404, ERRO_NAO_ENCONTRADO, "membro no outro");
    assert.equal(totalDeCanais(), 2);
  });

  it("nome repetido após limpeza dá 409; maiúsculas contam como diferentes", async () => {
    const geral = await novoCanal(app, dona.bearer, serverId, "geral");
    assertResposta(
      await criarCanal(app, dona.bearer, serverId, { name: "  geral  " }),
      409,
      ERRO_REPETIDO,
      "repetido com espaços",
    );
    const maiusculo = await novoCanal(app, dona.bearer, serverId, "Geral");
    assert.deepEqual(
      (await canais(app, dona.bearer, serverId)).map((c) => c.id).sort(),
      [geral.id, maiusculo.id].sort(),
    );
  });

  it("nomes: trim, acentos, emojis compostos, sem # e 64 pontos de código", async () => {
    const casos: [string, string][] = [
      ["  avisos  ", "avisos"],
      ["Ação & Coração", "Ação & Coração"],
      ["sapos 🐸👩🏽‍💻", "sapos 🐸👩🏽‍💻"],
      ["#jogos", "#jogos"],
      ["<b>html</b>", "<b>html</b>"],
      ["x", "x"],
      ["🐸".repeat(64), "🐸".repeat(64)],
      ["a".repeat(64), "a".repeat(64)],
    ];
    for (const [enviado, gravado] of casos) {
      assert.equal((await novoCanal(app, dona.bearer, serverId, enviado)).name, gravado, JSON.stringify(enviado));
    }
    assert.equal(totalDeCanais(), casos.length);
  });

  it("nome inválido: vazio, longo, várias linhas, controles, bidi e Unicode quebrado dão 400", async () => {
    const invalidos = [
      "",
      "   ",
      "a".repeat(65),
      "🐸".repeat(65),
      "linha\noutra",
      "tab\taqui",
      "nulo\u0000",
      "‮oculto",
      "​​",
      " ",
    ];
    for (const name of invalidos) {
      const r = await criarCanal(app, dona.bearer, serverId, { name });
      assert.equal(r.statusCode, 400, JSON.stringify(name));
      assert.match((r.json() as { erro: string }).erro, /nome do canal/);
    }
    // Metade de um par substituto: JSON válido, texto Unicode inválido.
    assert.equal((await criarCanal(app, dona.bearer, serverId, '{"name":"\\ud800"}')).statusCode, 400);
    assert.equal(totalDeCanais(), 0);
  });

  it("corpo: só { name } em texto; chaves extras, IDs e formatos errados dão 400", async () => {
    const corpos: unknown[] = [
      { name: "geral", serverId },
      { name: "geral", id: randomUUID() },
      { name: "geral", ownerId: dona.id },
      { nome: "geral" },
      {},
      { name: 123 },
      { name: null },
      ["geral"],
      "null",
      '"geral"',
      "{quebrado",
    ];
    for (const corpo of corpos) {
      const r = await criarCanal(app, dona.bearer, serverId, corpo);
      assert.equal(r.statusCode, 400, `${JSON.stringify(corpo)}: ${r.body}`);
      assert.deepEqual(Object.keys(r.json() as object), ["erro"]);
    }
    const semCorpo = await app.inject({
      method: "POST",
      url: `/servers/${serverId}/channels`,
      headers: { authorization: dona.bearer },
    });
    assert.equal(semCorpo.statusCode, 400);
    const texto = await app.inject({
      method: "POST",
      url: `/servers/${serverId}/channels`,
      headers: { authorization: dona.bearer, "content-type": "text/plain" },
      payload: "geral",
    });
    assert.equal(texto.statusCode, 415);
    const grande = await criarCanal(app, dona.bearer, serverId, { name: "x".repeat(5000) });
    assertResposta(grande, 413, { erro: "Os dados enviados são grandes demais." }, "corpo grande");
    assert.equal(totalDeCanais(), 0);
  });

  it("UUID malformado dá 400 em GET e POST, antes de consultar o servidor", async () => {
    for (const id of ["abc", serverId.toUpperCase(), `${serverId}0`, "1", "00000000-0000-0000-0000-00000000000g"]) {
      assertResposta(await listarCanais(app, dona.bearer, encodeURIComponent(id)), 400, ERRO_ID, `GET ${id}`);
      assertResposta(
        await criarCanal(app, dona.bearer, encodeURIComponent(id), { name: "geral" }),
        400,
        ERRO_ID,
        `POST ${id}`,
      );
    }
  });

  it("sessão ausente, inválida, vencida ou de conta apagada: 401", async () => {
    const agora = agoraEmSegundos();
    const claims = {
      sub: dona.id,
      iss: EMISSOR,
      aud: DESTINATARIO,
      iat: agora - DURACAO_TOKEN_SEGUNDOS - 1,
      exp: agora - 1,
    };
    const vencido = `Bearer ${montarToken(claims)}`;
    for (const autorizacao of [
      undefined,
      "Bearer a.b.c",
      "Basic abc",
      vencido,
      dona.bearer.replace("Bearer ", "Bearer x"),
    ]) {
      assertResposta(await listarCanais(app, autorizacao, serverId), 401, ERRO_SESSAO, `GET ${autorizacao}`);
      assertResposta(
        await criarCanal(app, autorizacao, serverId, { name: "geral" }),
        401,
        ERRO_SESSAO,
        `POST ${autorizacao}`,
      );
    }
    // O token é conferido antes do corpo e do UUID.
    assertResposta(await criarCanal(app, undefined, "abc", { serverId }), 401, ERRO_SESSAO, "POST inválido sem token");

    executar("DELETE FROM server_members WHERE user_id = ?", membro.id);
    executar("DELETE FROM users WHERE id = ?", membro.id);
    assertResposta(await listarCanais(app, membro.bearer, serverId), 401, ERRO_SESSAO, "GET conta apagada");
    assertResposta(
      await criarCanal(app, membro.bearer, serverId, { name: "geral" }),
      401,
      ERRO_SESSAO,
      "POST conta apagada",
    );
    assert.equal(totalDeCanais(), 0);
  });

  it("falha do banco responde 500 sem expor detalhes e não vira 409", async (t) => {
    t.mock.method(console, "error", () => {});
    executar(
      "CREATE TRIGGER falha_canal BEFORE INSERT ON server_channels BEGIN SELECT RAISE(ABORT, 'falha simulada'); END",
    );
    const r = await criarCanal(app, dona.bearer, serverId, { name: "geral" });
    assert.equal(r.statusCode, 500);
    assert.ok(!r.body.includes("falha simulada") && !r.body.includes("server_channels"));
    executar("DROP TRIGGER falha_canal");
    assert.equal(totalDeCanais(), 0);
    await novoCanal(app, dona.bearer, serverId, "geral");

    // Leitura com a tabela fora do lugar: 500, e não lista vazia.
    executar("ALTER TABLE server_channels RENAME TO server_channels_fora");
    const lista = await listarCanais(app, dona.bearer, serverId);
    assert.equal(lista.statusCode, 500);
    assert.ok(!lista.body.includes("server_channels"));
    executar("ALTER TABLE server_channels_fora RENAME TO server_channels");
    assert.equal((await canais(app, dona.bearer, serverId)).length, 1);
  });

  it("ordem: createdAt crescente e, no empate, id crescente", async () => {
    // IDs e horários fixos: o resultado não depende de UUIDs aleatórios.
    const linhas: [string, string, string][] = [
      ["00000000-0000-4000-8000-000000000003", "terceiro", "2026-12-17T10:00:00.000Z"],
      ["00000000-0000-4000-8000-000000000002", "empate b", "2026-12-17T09:00:00.000Z"],
      ["00000000-0000-4000-8000-000000000009", "primeiro", "2026-12-17T08:00:00.000Z"],
      ["00000000-0000-4000-8000-000000000001", "empate a", "2026-12-17T09:00:00.000Z"],
    ];
    for (const [id, name, criado] of linhas) {
      executar(
        "INSERT INTO server_channels (id, server_id, name, created_at) VALUES (?, ?, ?, ?)",
        id,
        serverId,
        name,
        criado,
      );
    }
    assert.deepEqual(
      (await canais(app, membro.bearer, serverId)).map((c) => c.name),
      ["primeiro", "empate a", "empate b", "terceiro"],
    );
  });

  it("duas criações simultâneas do mesmo nome: um 201 e um 409", async () => {
    const respostas = await Promise.all([
      criarCanal(app, dona.bearer, serverId, { name: "geral" }),
      criarCanal(app, dona.bearer, serverId, { name: "geral" }),
    ]);
    assert.deepEqual(respostas.map((r) => r.statusCode).sort(), [201, 409]);
    assert.equal(totalDeCanais(), 1);
  });
});

describe("canais de voz e renomear", () => {
  let app: FastifyInstance;
  let dona: Conta;
  let membro: Conta;
  let terceiro: Conta;
  let serverId: string;

  beforeEach(async () => {
    app = await abrir();
    dona = await criarConta(app, "dona");
    membro = await criarConta(app, "membro");
    terceiro = await criarConta(app, "terceiro");
    serverId = await novoServidor(app, dona.bearer, "Morro");
    await convidar(app, dona, serverId, membro);
  });

  afterEach(async () => {
    await app.close();
  });

  function renomear(bearer: string, channelId: string, corpo: unknown, servidor = serverId) {
    return app.inject({
      method: "PATCH",
      url: `/servers/${servidor}/channels/${channelId}`,
      headers: { authorization: bearer, "content-type": "application/json" },
      payload: JSON.stringify(corpo),
    });
  }

  it("cria canal de voz; texto e voz podem ter o mesmo nome; kind inválido dá 400", async () => {
    const texto = await novoCanal(app, dona.bearer, serverId, "geral");
    const voz = await criarCanal(app, dona.bearer, serverId, { name: "geral", kind: "voice" });
    assert.equal(voz.statusCode, 201, voz.body);
    assert.equal((voz.json() as { channel: Canal }).channel.kind, "voice");
    assert.equal((await criarCanal(app, dona.bearer, serverId, { name: "geral", kind: "voice" })).statusCode, 409);
    assert.equal((await criarCanal(app, dona.bearer, serverId, { name: "x", kind: "video" })).statusCode, 400);
    assert.equal((await criarCanal(app, dona.bearer, serverId, { name: "x", kind: "voice", extra: 1 })).statusCode, 400);
    const lista = (await canais(app, membro.bearer, serverId)).sort((a, b) => a.kind.localeCompare(b.kind));
    assert.deepEqual(lista.map((c) => [c.name, c.kind]), [["geral", "text"], ["geral", "voice"]]);
    assert.equal(lista[0]?.id, texto.id);
  });

  it("canal de voz tem chat (como no Discord); quem não é do servidor recebe 404", async () => {
    const voz = (await criarCanal(app, dona.bearer, serverId, { name: "sala", kind: "voice" })).json() as { channel: Canal };
    const postar = (bearer: string) =>
      app.inject({
        method: "POST",
        url: `/servers/${serverId}/channels/${voz.channel.id}/messages`,
        headers: { authorization: bearer, "content-type": "application/json" },
        payload: JSON.stringify({ text: "oi", clientMessageId: randomUUID() }),
      });
    const r = await postar(dona.bearer);
    assert.equal(r.statusCode, 201, r.body);
    assert.equal((await postar(terceiro.bearer)).statusCode, 404);
  });

  it("o dono renomeia; membro, terceiro e canal inexistente recebem 404", async () => {
    const canal = await novoCanal(app, dona.bearer, serverId, "geral");
    const r = await renomear(dona.bearer, canal.id, { name: "  conversa  " });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual((r.json() as { channel: Canal }).channel, { ...canal, name: "conversa" });
    assert.deepEqual((await canais(app, membro.bearer, serverId)).map((c) => c.name), ["conversa"]);
    assertResposta(await renomear(membro.bearer, canal.id, { name: "intruso" }), 404, ERRO_NAO_ENCONTRADO, "membro");
    assertResposta(await renomear(terceiro.bearer, canal.id, { name: "intruso" }), 404, ERRO_NAO_ENCONTRADO, "terceiro");
    assertResposta(await renomear(dona.bearer, INEXISTENTE, { name: "x" }), 404, ERRO_NAO_ENCONTRADO, "canal inexistente");
    assertResposta(await renomear(dona.bearer, canal.id, { name: "x" }, INEXISTENTE), 404, ERRO_NAO_ENCONTRADO, "servidor inexistente");
    assert.deepEqual((await canais(app, dona.bearer, serverId)).map((c) => c.name), ["conversa"]);
  });

  it("renomear: nome repetido do mesmo tipo dá 409, corpo errado dá 400, ID malformado dá 400", async () => {
    const a = await novoCanal(app, dona.bearer, serverId, "a");
    await novoCanal(app, dona.bearer, serverId, "b");
    await criarCanal(app, dona.bearer, serverId, { name: "c", kind: "voice" });
    assertResposta(await renomear(dona.bearer, a.id, { name: "b" }), 409, ERRO_REPETIDO, "repetido");
    assert.equal((await renomear(dona.bearer, a.id, { name: "c" })).statusCode, 200, "mesmo nome de um canal de voz");
    assert.equal((await renomear(dona.bearer, a.id, { name: "" })).statusCode, 400);
    assert.equal((await renomear(dona.bearer, a.id, { name: "d", kind: "voice" })).statusCode, 400);
    assertResposta(await renomear(dona.bearer, "nao-e-uuid", { name: "d" }), 400, ERRO_ID, "id");
  });
});

describe("canais de voz: migração", () => {
  it("cada canal antigo ganha um canal de voz com o mesmo nome", async () => {
    const dona = { id: randomUUID(), username: "dona_voz", createdAt: "2026-12-01T10:00:00.000Z" };
    await bancoComMigracoes(temporaria.caminhoBanco, 13, [dona]);
    const serverId = randomUUID();
    const canalId = randomUUID();
    executar("INSERT INTO servers (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)", serverId, "Antigo", dona.id, "2026-12-02T10:00:00.000Z");
    executar("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", serverId, dona.id);
    executar("INSERT INTO server_channels (id, server_id, name, created_at) VALUES (?, ?, ?, ?)", canalId, serverId, "geral", "2026-12-02T11:00:00.000Z");

    const app = await abrir();
    try {
      const lista = (await canais(app, await entrarComo(app, "dona_voz"), serverId)).sort((a, b) => a.kind.localeCompare(b.kind));
      assert.equal(lista.length, 2);
      assert.deepEqual(lista[0], { id: canalId, serverId, name: "geral", kind: "text", createdAt: "2026-12-02T11:00:00.000Z" });
      assert.equal(lista[1]?.kind, "voice");
      assert.equal(lista[1]?.name, "geral");
      assert.match(lista[1]?.id ?? "", UUID);
    } finally {
      await app.close();
    }
  });
});

describe("perfil de outra pessoa (cartão)", () => {
  it("lê quem divide servidor (e a si mesmo); terceiros e IDs soltos recebem 404", async () => {
    const app = await abrir();
    try {
      const dona = await criarConta(app, "dona_card");
      const membro = await criarConta(app, "membro_card");
      const terceiro = await criarConta(app, "terceiro_card");
      const serverId = await novoServidor(app, dona.bearer, "Morro");
      await convidar(app, dona, serverId, membro);
      const salvar = await app.inject({
        method: "PATCH",
        url: "/auth/me/profile",
        headers: { authorization: dona.bearer, "content-type": "application/json" },
        payload: JSON.stringify({ bio: "oi, sou a dona" }),
      });
      assert.equal(salvar.statusCode, 200, salvar.body);
      const ler = (bearer: string, id: string) =>
        app.inject({ method: "GET", url: `/users/${id}/profile`, headers: { authorization: bearer } });

      const visto = await ler(membro.bearer, dona.id);
      assert.equal(visto.statusCode, 200, visto.body);
      assert.deepEqual(visto.json(), { profile: { id: dona.id, username: "dona_card", displayName: "dona_card", bio: "oi, sou a dona" } });
      assert.equal((await ler(dona.bearer, dona.id)).statusCode, 200, "a si mesma");
      assert.equal((await ler(terceiro.bearer, dona.id)).statusCode, 404, "sem servidor em comum");
      assert.equal((await ler(membro.bearer, INEXISTENTE)).statusCode, 404);
      assert.equal((await ler(membro.bearer, "nao-e-uuid")).statusCode, 400);
      assert.equal((await app.inject({ method: "GET", url: `/users/${dona.id}/profile` })).statusCode, 401);
    } finally {
      await app.close();
    }
  });
});
