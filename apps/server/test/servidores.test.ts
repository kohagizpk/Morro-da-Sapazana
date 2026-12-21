// 1.2.1 · Servidores (comunidades): POST e GET /servers, dono e membros,
// transação da criação, migração e troca do @.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import { DESTINATARIO, DURACAO_TOKEN_SEGUNDOS, EMISSOR } from "../src/auth/token.ts";
import { ORIGENS_DO_APP } from "../src/cors.ts";
import {
  agoraEmSegundos,
  alterarPerfil,
  bancoComMigracoes,
  cadastrar,
  CHAVE_TESTE,
  contarMigracoesAplicadas,
  criarPastaTemporaria,
  criarServidor,
  entrar,
  listarServidores,
  montarToken,
  SENHA_FICTICIA,
  totalDeMigracoes,
  type PastaTemporaria,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_SESSAO = { erro: "Sessão inválida ou expirada." };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

interface Servidor {
  id: string;
  name: string;
  createdAt: string;
  isOwner: boolean;
}

function abrir(caminhoBanco: string): Promise<FastifyInstance> {
  return construirApp({ caminhoBanco, chaveJwt: CHAVE_TESTE, limiteCadastro: LIMITE_FOLGADO, limiteLogin: LIMITE_FOLGADO });
}

async function entrarComo(app: FastifyInstance, username: string): Promise<string> {
  const login = await entrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(login.statusCode, 200, login.body);
  return `Bearer ${(login.json() as { accessToken: string }).accessToken}`;
}

async function criarConta(app: FastifyInstance, username: string): Promise<{ id: string; bearer: string }> {
  const r = await cadastrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(r.statusCode, 201, r.body);
  return { id: (r.json() as { user: { id: string } }).user.id, bearer: await entrarComo(app, username) };
}

async function criar(app: FastifyInstance, bearer: string, name: string): Promise<Servidor> {
  const r = await criarServidor(app, bearer, { name });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.headers["cache-control"], "no-store");
  const corpo = r.json() as { server: Servidor };
  assert.deepEqual(Object.keys(corpo), ["server"]);
  return corpo.server;
}

async function lista(app: FastifyInstance, bearer: string): Promise<Servidor[]> {
  const r = await listarServidores(app, bearer);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.headers["cache-control"], "no-store");
  const corpo = r.json() as { servers: Servidor[] };
  assert.deepEqual(Object.keys(corpo), ["servers"]);
  return corpo.servers;
}

// Consulta direta ao arquivo temporário, sem passar pela API.
function consultar(caminhoBanco: string, sql: string, ...valores: string[]): Record<string, unknown>[] {
  const banco = new DatabaseSync(caminhoBanco);
  try {
    return banco
      .prepare(sql)
      .all(...valores)
      .map((linha) => ({ ...linha }));
  } finally {
    banco.close();
  }
}

function executar(caminhoBanco: string, sql: string, ...valores: string[]): void {
  const banco = new DatabaseSync(caminhoBanco);
  try {
    banco.exec("PRAGMA foreign_keys = ON");
    banco.prepare(sql).run(...valores);
  } finally {
    banco.close();
  }
}

function assertSessaoInvalida(r: LightMyRequestResponse, rotulo: string): void {
  assert.equal(r.statusCode, 401, `${rotulo}: ${r.body}`);
  assert.deepEqual(r.json(), ERRO_SESSAO, rotulo);
  assert.equal(r.headers["www-authenticate"], "Bearer", rotulo);
  assert.equal(r.headers["cache-control"], "no-store", rotulo);
}

describe("servidores: migração e persistência", () => {
  let temporaria: PastaTemporaria;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
  });

  afterEach(async () => {
    await temporaria.remover();
  });

  it("banco da 1.1d ganha as tabelas sem perder contas, perfil ou login", async () => {
    const antiga = { id: randomUUID(), username: "conta_antiga", createdAt: "2026-12-01T10:00:00.000Z" };
    const hash = await bancoComMigracoes(temporaria.caminhoBanco, 2, [antiga]);
    executar(temporaria.caminhoBanco, "UPDATE users SET display_name = 'Antiga 🐸', bio = 'oi' WHERE id = ?", antiga.id);

    const app = await abrir(temporaria.caminhoBanco);
    try {
      assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), totalDeMigracoes());
      assert.deepEqual(
        consultar(temporaria.caminhoBanco, "SELECT id, username, password_hash, created_at, display_name, bio FROM users"),
        [{ id: antiga.id, username: "conta_antiga", password_hash: hash, created_at: antiga.createdAt, display_name: "Antiga 🐸", bio: "oi" }],
      );
      const bearer = await entrarComo(app, "conta_antiga");
      assert.deepEqual(await lista(app, bearer), []);
      const criado = await criar(app, bearer, "Primeiro");
      assert.deepEqual(await lista(app, bearer), [criado]);
    } finally {
      await app.close();
    }
  });

  it("tabelas com chaves estrangeiras e par servidor/conta único", async () => {
    const app = await abrir(temporaria.caminhoBanco);
    try {
      const { id: dono, bearer } = await criarConta(app, "dona");
      const { id: outra } = await criarConta(app, "outra");
      const servidor = await criar(app, bearer, "Comunidade");

      // O vínculo do dono já existe: repetir o par é recusado.
      assert.throws(
        () => executar(temporaria.caminhoBanco, "INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", servidor.id, dono),
        /UNIQUE constraint failed/,
      );
      // Servidor ou conta inexistente: recusado pelas chaves estrangeiras.
      assert.throws(
        () => executar(temporaria.caminhoBanco, "INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", randomUUID(), outra),
        /FOREIGN KEY constraint failed/,
      );
      assert.throws(
        () => executar(temporaria.caminhoBanco, "INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", servidor.id, randomUUID()),
        /FOREIGN KEY constraint failed/,
      );
      assert.throws(
        () =>
          executar(
            temporaria.caminhoBanco,
            "INSERT INTO servers (id, name, owner_id, created_at) VALUES (?, 'x', ?, '2026-12-17T00:00:00.000Z')",
            randomUUID(),
            randomUUID(),
          ),
        /FOREIGN KEY constraint failed/,
      );
      // A propriedade fica só em servers.owner_id; server_members guarda só admin, silêncio e ensurdecimento.
      assert.deepEqual(
        consultar(temporaria.caminhoBanco, "SELECT name FROM pragma_table_info('server_members') ORDER BY cid").map((l) => l.name),
        ["server_id", "user_id", "admin", "muted", "deafened"],
      );
    } finally {
      await app.close();
    }
  });

  it("a lista continua igual depois de fechar e reabrir o banco, sem repetir migrações", async () => {
    let app = await abrir(temporaria.caminhoBanco);
    let antes: Servidor[];
    try {
      const { bearer } = await criarConta(app, "dona");
      await criar(app, bearer, "Um");
      await criar(app, bearer, "Dois");
      antes = await lista(app, bearer);
    } finally {
      await app.close();
    }
    const migracoes = contarMigracoesAplicadas(temporaria.caminhoBanco);

    app = await abrir(temporaria.caminhoBanco);
    try {
      // Nova instância, nova chave: precisa entrar de novo.
      const bearer = await entrarComo(app, "dona");
      assert.deepEqual(await lista(app, bearer), antes);
      assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), migracoes);
    } finally {
      await app.close();
    }
  });
});

describe("POST e GET /servers", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;
  let dona: { id: string; bearer: string };

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await abrir(temporaria.caminhoBanco);
    dona = await criarConta(app, "dona");
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  const contarServidores = () => consultar(temporaria.caminhoBanco, "SELECT COUNT(*) AS total FROM servers")[0]?.total;

  it("conta nova recebe lista vazia", async () => {
    assert.deepEqual(await lista(app, dona.bearer), []);
  });

  it("cria com UUID e data UTC do backend, e grava dono e vínculo", async () => {
    const antes = Date.now();
    const servidor = await criar(app, dona.bearer, "Morro dos Sapos");
    assert.deepEqual(Object.keys(servidor), ["id", "name", "createdAt", "isOwner"]);
    assert.match(servidor.id, UUID);
    assert.match(servidor.createdAt, ISO_UTC);
    assert.ok(Date.parse(servidor.createdAt) >= antes - 1000 && Date.parse(servidor.createdAt) <= Date.now() + 1000);
    assert.equal(servidor.name, "Morro dos Sapos");
    assert.equal(servidor.isOwner, true);

    assert.deepEqual(consultar(temporaria.caminhoBanco, "SELECT id, name, owner_id, created_at FROM servers"), [
      { id: servidor.id, name: "Morro dos Sapos", owner_id: dona.id, created_at: servidor.createdAt },
    ]);
    assert.deepEqual(consultar(temporaria.caminhoBanco, "SELECT server_id, user_id FROM server_members"), [
      { server_id: servidor.id, user_id: dona.id },
    ]);
    assert.deepEqual(await lista(app, dona.bearer), [servidor]);
  });

  it("nomes: trim, acentos, emojis compostos, repetidos e 64 pontos de código", async () => {
    const casos: [string, string][] = [
      ["  Comunidade  ", "Comunidade"],
      ["Ação & Coração", "Ação & Coração"],
      ["Sapos 🐸👩🏽‍💻", "Sapos 🐸👩🏽‍💻"],
      ["<b>html</b>", "<b>html</b>"],
      ["x", "x"],
      ["🐸".repeat(64), "🐸".repeat(64)],
      ["a".repeat(64), "a".repeat(64)],
      ["Comunidade", "Comunidade"], // repetido
    ];
    const criados: Servidor[] = [];
    for (const [enviado, gravado] of casos) {
      const servidor = await criar(app, dona.bearer, enviado);
      assert.equal(servidor.name, gravado, JSON.stringify(enviado));
      criados.push(servidor);
    }
    assert.equal(new Set(criados.map((s) => s.id)).size, casos.length);
    // Mesma regra da API: createdAt e, no empate (mesmo milissegundo), o id.
    const esperados = [...criados].sort((a, b) =>
      a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1,
    );
    assert.deepEqual(
      (await lista(app, dona.bearer)).map((s) => [s.id, s.name]),
      esperados.map((s) => [s.id, s.name]),
    );
  });

  it("recusa nomes inválidos com 400, sem gravar nada", async () => {
    const casos: [unknown, string][] = [
      [{ name: "" }, "vazio"],
      [{ name: "   " }, "só espaços"],
      [{ name: "​‍" }, "só invisíveis"],
      [{ name: "⠀" }, "braille em branco"],
      [{ name: "a".repeat(65) }, "65"],
      [{ name: "🐸".repeat(65) }, "65 emojis"],
      [{ name: "duas\nlinhas" }, "quebra de linha"],
      [{ name: "a\tb" }, "tabulação"],
      [{ name: "a b" }, "separador de linha"],
      [{ name: "a‮b" }, "controle de direção"],
      [{ name: "a\u0000b" }, "nulo"],
      ['{"name":"meio \\ud83d emoji"}', "Unicode quebrado"],
    ];
    for (const [corpo, rotulo] of casos) {
      const r = await criarServidor(app, dona.bearer, corpo);
      assert.equal(r.statusCode, 400, `${rotulo}: ${r.body}`);
      assert.match((r.json() as { erro: string }).erro, /nome do servidor/, rotulo);
    }
    assert.equal(contarServidores(), 0);
  });

  it("recusa corpo e tipos errados, inclusive dono ou membros vindos do cliente", async () => {
    const casos: unknown[] = [
      {},
      [],
      [{ name: "x" }],
      "texto",
      null,
      { name: null },
      { name: 1 },
      { name: ["x"] },
      { name: { texto: "x" } },
      { nome: "x" },
      { name: "x", ownerId: randomUUID() },
      { name: "x", isOwner: false },
      { name: "x", id: randomUUID() },
      { name: "x", members: [] },
      { name: "x", createdAt: "2000-01-01T00:00:00.000Z" },
    ];
    for (const corpo of casos) {
      const r = await criarServidor(app, dona.bearer, JSON.stringify(corpo));
      assert.equal(r.statusCode, 400, `${JSON.stringify(corpo)}: ${r.body}`);
    }
    for (const corpo of ["", "{", '{"name":"x"'] as const) {
      const r = await criarServidor(app, dona.bearer, corpo);
      assert.equal(r.statusCode, 400, `JSON ${JSON.stringify(corpo)}`);
    }
    const texto = await app.inject({
      method: "POST",
      url: "/servers",
      headers: { authorization: dona.bearer, "content-type": "text/plain" },
      payload: "name=x",
    });
    assert.equal(texto.statusCode, 415);
    const grande = await criarServidor(app, dona.bearer, { name: "x".repeat(5000) });
    assert.equal(grande.statusCode, 413);
    assert.equal(contarServidores(), 0);
  });

  it("cada conta vê só os seus servidores, sem dados de outras contas", async () => {
    const bruno = await criarConta(app, "bruno");
    const daDona = await criar(app, dona.bearer, "Comunidade A");
    const doBruno = await criar(app, bruno.bearer, "Comunidade B");
    assert.deepEqual(await lista(app, dona.bearer), [daDona]);
    assert.deepEqual(await lista(app, bruno.bearer), [doBruno]);

    const corpo = (await listarServidores(app, dona.bearer)).body;
    for (const segredo of [dona.id, bruno.id, "bruno", "dona", "owner", "member", "password", "invite"]) {
      assert.ok(!corpo.includes(segredo), segredo);
    }
  });

  it("membro sem propriedade vê o servidor com isOwner false", async () => {
    const bruno = await criarConta(app, "bruno");
    const servidor = await criar(app, dona.bearer, "Compartilhado");
    // Ainda não há convites: o vínculo é preparado direto no banco de teste.
    executar(temporaria.caminhoBanco, "INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", servidor.id, bruno.id);

    assert.deepEqual(await lista(app, bruno.bearer), [{ ...servidor, isOwner: false }]);
    assert.deepEqual(await lista(app, dona.bearer), [servidor]);
  });

  it("ordem estável por data de criação e, no empate, por ID", async () => {
    const bruno = await criarConta(app, "bruno");
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()].sort();
    const linhas: [string, string, string][] = [
      [ids[3] as string, "Mesmo horário, ID maior", "2026-01-01T00:00:00.000Z"],
      [ids[1] as string, "Mais novo", "2026-02-01T00:00:00.000Z"],
      [ids[2] as string, "Mesmo horário, ID menor", "2026-01-01T00:00:00.000Z"],
      [ids[0] as string, "Mais antigo", "2025-12-31T23:59:59.999Z"],
    ];
    for (const [id, name, criadoEm] of linhas) {
      executar(temporaria.caminhoBanco, "INSERT INTO servers (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)", id, name, bruno.id, criadoEm);
      executar(temporaria.caminhoBanco, "INSERT INTO server_members (server_id, user_id) VALUES (?, ?)", id, dona.id);
    }
    const esperado = ["Mais antigo", "Mesmo horário, ID menor", "Mesmo horário, ID maior", "Mais novo"];
    for (let vez = 0; vez < 3; vez++) {
      assert.deepEqual(
        (await lista(app, dona.bearer)).map((s) => s.name),
        esperado,
      );
    }
    assert.ok((await lista(app, dona.bearer)).every((s) => !s.isOwner));
  });

  it("falha ao gravar o vínculo desfaz a criação inteira (transação)", async (t) => {
    executar(
      temporaria.caminhoBanco,
      "CREATE TRIGGER falha_de_teste BEFORE INSERT ON server_members BEGIN SELECT RAISE(ABORT, 'falha de teste'); END",
    );
    t.mock.method(console, "error", () => {});
    const r = await criarServidor(app, dona.bearer, { name: "Não fica" });
    assert.equal(r.statusCode, 500);
    assert.ok(!r.body.includes("falha de teste") && !r.body.includes("server_members"));
    assert.equal(contarServidores(), 0);

    executar(temporaria.caminhoBanco, "DROP TRIGGER falha_de_teste");
    const servidor = await criar(app, dona.bearer, "Agora fica");
    assert.deepEqual(await lista(app, dona.bearer), [servidor]);
  });

  it("criações ao mesmo tempo: cada uma com o próprio vínculo, sem mistura", async () => {
    const bruno = await criarConta(app, "bruno");
    const pedidos = Array.from({ length: 20 }, (_, i) =>
      criarServidor(app, i % 2 === 0 ? dona.bearer : bruno.bearer, { name: `S${i}` }),
    );
    const respostas = await Promise.all(pedidos);
    assert.ok(respostas.every((r) => r.statusCode === 201));
    assert.equal(contarServidores(), 20);
    assert.deepEqual(
      consultar(
        temporaria.caminhoBanco,
        "SELECT COUNT(*) AS total FROM servers s JOIN server_members m ON m.server_id = s.id AND m.user_id = s.owner_id",
      )[0],
      { total: 20 },
    );
    assert.equal((await lista(app, dona.bearer)).length, 10);
    assert.equal((await lista(app, bruno.bearer)).length, 10);
  });

  it("trocar o @ mantém a propriedade, com o token atual e no login pelo @ novo", async () => {
    const servidor = await criar(app, dona.bearer, "Meu servidor");
    const troca = await alterarPerfil(app, dona.bearer, { username: "dona_nova" });
    assert.equal(troca.statusCode, 200, troca.body);
    assert.deepEqual(await lista(app, dona.bearer), [servidor]);
    assert.deepEqual(await lista(app, await entrarComo(app, "dona_nova")), [servidor]);
  });

  it("sessão inválida, vencida ou de conta apagada: 401 sem tocar no banco", async () => {
    const agora = agoraEmSegundos();
    const claims = { sub: dona.id, iss: EMISSOR, aud: DESTINATARIO, iat: agora - DURACAO_TOKEN_SEGUNDOS - 1, exp: agora - 1 };
    const vencido = `Bearer ${montarToken(claims)}`;
    for (const autorizacao of [undefined, "Bearer a.b.c", "Basic abc", vencido, dona.bearer.replace("Bearer ", "Bearer x")]) {
      assertSessaoInvalida(await listarServidores(app, autorizacao), `GET ${autorizacao}`);
      assertSessaoInvalida(await criarServidor(app, autorizacao, { name: "x" }), `POST ${autorizacao}`);
    }
    // O token é conferido antes do corpo.
    assertSessaoInvalida(await criarServidor(app, undefined, { ownerId: dona.id }), "POST inválido sem token");
    assert.equal(contarServidores(), 0);

    executar(temporaria.caminhoBanco, "DELETE FROM users WHERE id = ?", dona.id);
    assertSessaoInvalida(await listarServidores(app, dona.bearer), "GET conta apagada");
    assertSessaoInvalida(await criarServidor(app, dona.bearer, { name: "x" }), "POST conta apagada");
    assert.equal(contarServidores(), 0);
  });

  for (const origem of ORIGENS_DO_APP) {
    it(`preflight, POST e GET de ${origem}: liberados com Authorization e JSON, sem cookies`, async () => {
      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/servers",
        headers: {
          origin: origem,
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization,content-type",
        },
      });
      assert.equal(preflight.statusCode, 204);
      assert.equal(preflight.headers["access-control-allow-origin"], origem);
      assert.equal(preflight.headers["access-control-allow-credentials"], undefined);
      const criado = await criarServidor(app, dona.bearer, { name: "Pelo app" }, { origin: origem });
      assert.equal(criado.statusCode, 201);
      assert.equal(criado.headers["access-control-allow-origin"], origem);
      const lido = await app.inject({ method: "GET", url: "/servers", headers: { authorization: dona.bearer, origin: origem } });
      assert.equal(lido.statusCode, 200);
      assert.equal(lido.headers["access-control-allow-origin"], origem);
    });
  }

  it("origem externa não recebe CORS", async () => {
    const r = await app.inject({
      method: "OPTIONS",
      url: "/servers",
      headers: { origin: "https://exemplo.invalid", "access-control-request-method": "POST" },
    });
    assert.equal(r.headers["access-control-allow-origin"], undefined);
  });
});
