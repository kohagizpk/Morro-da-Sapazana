// 1.2.3 · Convites: gerar, listar, revogar e aceitar. Contas fictícias, banco
// temporário e relógio controlado (só para a validade dos convites).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp, type OpcoesApp } from "../src/app.ts";
import { DURACAO_CONVITE_MS, hashDoCodigo } from "../src/convites.ts";
import {
  alterarPerfil,
  bancoComMigracoes,
  cadastrar,
  CHAVE_TESTE,
  contarMigracoesAplicadas,
  criarPastaTemporaria,
  criarServidor,
  entrar,
  listarServidores,
  SENHA_FICTICIA,
  totalDeMigracoes,
  type PastaTemporaria,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const FORMATO_CODIGO = /^[A-Za-z0-9_-]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ERRO_CONVITE = { erro: "Convite inválido, vencido ou revogado." };
const ERRO_NAO_ENCONTRADO = { erro: "Servidor ou convite não encontrado." };
const INICIO = Date.parse("2026-12-17T12:00:00.000Z");

interface Servidor {
  id: string;
  name: string;
  createdAt: string;
  isOwner: boolean;
}
interface ConviteCriado {
  id: string;
  code: string;
  createdAt: string;
  expiresAt: string;
}

let temporaria: PastaTemporaria;
let relogio = INICIO;

function abrir(extras: Partial<OpcoesApp> = {}): Promise<FastifyInstance> {
  return construirApp({
    caminhoBanco: temporaria.caminhoBanco,
    chaveJwt: CHAVE_TESTE,
    limiteCadastro: LIMITE_FOLGADO,
    limiteLogin: LIMITE_FOLGADO,
    limiteGeracaoConvites: LIMITE_FOLGADO,
    limiteEntradaConvite: LIMITE_FOLGADO,
    agora: () => relogio,
    ...extras,
  });
}

function pedir(
  app: FastifyInstance,
  method: "GET" | "POST",
  url: string,
  bearer?: string,
  corpo?: unknown,
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {};
  if (bearer !== undefined) headers.authorization = bearer;
  if (corpo !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    payload: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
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

async function novoServidor(app: FastifyInstance, bearer: string, name: string): Promise<Servidor> {
  const r = await criarServidor(app, bearer, { name });
  assert.equal(r.statusCode, 201, r.body);
  return (r.json() as { server: Servidor }).server;
}

async function gerar(app: FastifyInstance, bearer: string, serverId: string): Promise<ConviteCriado> {
  const r = await pedir(app, "POST", `/servers/${serverId}/invites`, bearer);
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.headers["cache-control"], "no-store");
  const corpo = r.json() as { invite: ConviteCriado };
  assert.deepEqual(Object.keys(corpo), ["invite"]);
  return corpo.invite;
}

async function convitesAtivos(app: FastifyInstance, bearer: string, serverId: string): Promise<{ id: string; createdAt: string; expiresAt: string }[]> {
  const r = await pedir(app, "GET", `/servers/${serverId}/invites`, bearer);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.headers["cache-control"], "no-store");
  return (r.json() as { invites: { id: string; createdAt: string; expiresAt: string }[] }).invites;
}

function aceitar(app: FastifyInstance, bearer: string | undefined, code: unknown): Promise<LightMyRequestResponse> {
  return pedir(app, "POST", "/invites/accept", bearer, { code });
}

function revogar(app: FastifyInstance, bearer: string, serverId: string, inviteId: string): Promise<LightMyRequestResponse> {
  return pedir(app, "POST", `/servers/${serverId}/invites/${inviteId}/revoke`, bearer);
}

async function minhaLista(app: FastifyInstance, bearer: string): Promise<Servidor[]> {
  const r = await listarServidores(app, bearer);
  assert.equal(r.statusCode, 200, r.body);
  return (r.json() as { servers: Servidor[] }).servers;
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

function membros(serverId: string): string[] {
  return consultar("SELECT user_id FROM server_members WHERE server_id = ? ORDER BY user_id", serverId).map((l) => String(l.user_id));
}

beforeEach(async () => {
  temporaria = await criarPastaTemporaria();
  relogio = INICIO;
});

afterEach(async () => {
  await temporaria.remover();
});

describe("convites: migração e persistência", () => {
  it("banco da 1.2.1 ganha a tabela de convites sem perder contas", async () => {
    const antiga = { id: randomUUID(), username: "conta_antiga", createdAt: "2026-12-01T10:00:00.000Z" };
    await bancoComMigracoes(temporaria.caminhoBanco, 3, [antiga]);
    const app = await abrir();
    try {
      assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), totalDeMigracoes());
      const bearer = await entrarComo(app, "conta_antiga");
      const servidor = await novoServidor(app, bearer, "Antigo");
      assert.deepEqual(await convitesAtivos(app, bearer, servidor.id), []);
      const colunas = consultar("PRAGMA table_info(server_invites)").map((c) => c.name);
      assert.deepEqual(colunas, ["id", "server_id", "code_hash", "created_at", "expires_at", "revoked_at", "recipient_id", "friendship_id"]);
    } finally {
      await app.close();
    }
  });

  it("migração 0009 preserva códigos criados antes dos convites diretos", async () => {
    const dona = { id: randomUUID(), username: "dona_antiga", createdAt: new Date(INICIO).toISOString() };
    const servidor = randomUUID();
    const id = randomUUID();
    const code = "A".repeat(32);
    await bancoComMigracoes(temporaria.caminhoBanco, 9, [dona]);
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      banco.prepare("INSERT INTO servers (id, owner_id, name, created_at) VALUES (?, ?, ?, ?)")
        .run(servidor, dona.id, "Servidor antigo", dona.createdAt);
      banco.prepare("INSERT INTO server_invites (id, server_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
        .run(id, servidor, hashDoCodigo(code), dona.createdAt, new Date(INICIO + DURACAO_CONVITE_MS).toISOString());
    } finally {
      banco.close();
    }
    const app = await abrir();
    try {
      const amiga = await criarConta(app, "amiga_nova");
      const r = await aceitar(app, amiga.bearer, code);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().server.id, servidor);
    } finally {
      await app.close();
    }
  });

  it("convite e código continuam valendo depois de fechar e reabrir", async () => {
    let app = await abrir();
    const dona = await criarConta(app, "dona");
    await criarConta(app, "amiga");
    const servidor = await novoServidor(app, dona.bearer, "Persistente");
    const convite = await gerar(app, dona.bearer, servidor.id);
    await app.close();

    app = await abrir();
    try {
      // A chave do token é fixa nos testes, mas o login de novo confirma o fluxo real.
      const donaDeNovo = await entrarComo(app, "dona");
      assert.deepEqual(await convitesAtivos(app, donaDeNovo, servidor.id), [
        { id: convite.id, createdAt: convite.createdAt, expiresAt: convite.expiresAt },
      ]);
      const r = await aceitar(app, await entrarComo(app, "amiga"), convite.code);
      assert.equal(r.statusCode, 200, r.body);
    } finally {
      await app.close();
    }
  });
});

describe("convites: gerar, listar e revogar", () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = await abrir();
  });
  afterEach(async () => {
    await app.close();
  });

  it("lista vazia e criação com código só na resposta, UUID e validade de 24 h", async () => {
    const dona = await criarConta(app, "dona");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    assert.deepEqual(await convitesAtivos(app, dona.bearer, servidor.id), []);

    const convite = await gerar(app, dona.bearer, servidor.id);
    assert.match(convite.id, UUID);
    assert.match(convite.code, FORMATO_CODIGO);
    assert.notEqual(convite.code, convite.id);
    assert.match(convite.createdAt, ISO_UTC);
    assert.equal(convite.createdAt, new Date(INICIO).toISOString());
    assert.equal(Date.parse(convite.expiresAt) - Date.parse(convite.createdAt), DURACAO_CONVITE_MS);

    // A lista nunca traz o código.
    const lista = await convitesAtivos(app, dona.bearer, servidor.id);
    assert.deepEqual(lista, [{ id: convite.id, createdAt: convite.createdAt, expiresAt: convite.expiresAt }]);
    assert.ok(!JSON.stringify(lista).includes(convite.code));
  });

  it("o banco guarda só o SHA-256 do código, nunca o código em claro", async () => {
    const dona = await criarConta(app, "dona");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    assert.deepEqual(consultar("SELECT id, code_hash FROM server_invites"), [{ id: convite.id, code_hash: hashDoCodigo(convite.code) }]);
    // Nenhum arquivo do banco (principal, WAL, memória compartilhada) contém o código.
    await app.close();
    for (const arquivo of readdirSync(temporaria.pasta)) {
      assert.ok(!readFileSync(path.join(temporaria.pasta, arquivo)).includes(convite.code), arquivo);
    }
    app = await abrir();
  });

  it("ordem estável por criação e, no empate, por ID", async () => {
    const dona = await criarConta(app, "dona");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const mesmoInstante = [await gerar(app, dona.bearer, servidor.id), await gerar(app, dona.bearer, servidor.id)];
    relogio += 1000;
    const depois = await gerar(app, dona.bearer, servidor.id);
    const esperado = [...mesmoInstante.map((c) => c.id).sort(), depois.id];
    assert.deepEqual((await convitesAtivos(app, dona.bearer, servidor.id)).map((c) => c.id), esperado);
  });

  it("revoga só o convite indicado; revogar de novo continua 204", async () => {
    const dona = await criarConta(app, "dona");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const a = await gerar(app, dona.bearer, servidor.id);
    const b = await gerar(app, dona.bearer, servidor.id);
    const r = await revogar(app, dona.bearer, servidor.id, a.id);
    assert.equal(r.statusCode, 204);
    assert.equal(r.body, "");
    assert.equal(r.headers["cache-control"], "no-store");
    assert.deepEqual((await convitesAtivos(app, dona.bearer, servidor.id)).map((c) => c.id), [b.id]);
    const primeira = consultar("SELECT revoked_at FROM server_invites WHERE id = ?", a.id)[0]?.revoked_at;
    relogio += 5000;
    assert.equal((await revogar(app, dona.bearer, servidor.id, a.id)).statusCode, 204);
    assert.equal(consultar("SELECT revoked_at FROM server_invites WHERE id = ?", a.id)[0]?.revoked_at, primeira);
    assert.equal(consultar("SELECT revoked_at FROM server_invites WHERE id = ?", b.id)[0]?.revoked_at, null);
  });

  it("dois servidores com donos diferentes: revogação e consulta cruzadas recebem 404", async () => {
    const ana = await criarConta(app, "ana");
    const bia = await criarConta(app, "bia");
    const daAna = await novoServidor(app, ana.bearer, "Da Ana");
    const daBia = await novoServidor(app, bia.bearer, "Da Bia");
    const conviteAna = await gerar(app, ana.bearer, daAna.id);
    const conviteBia = await gerar(app, bia.bearer, daBia.id);

    // Bia tenta revogar o convite da Ana pelo servidor da Ana e pelo dela.
    for (const r of [await revogar(app, bia.bearer, daAna.id, conviteAna.id), await revogar(app, bia.bearer, daBia.id, conviteAna.id)]) {
      assert.equal(r.statusCode, 404, r.body);
      assert.deepEqual(r.json(), ERRO_NAO_ENCONTRADO);
    }
    assert.equal((await pedir(app, "GET", `/servers/${daAna.id}/invites`, bia.bearer)).statusCode, 404);
    assert.equal((await pedir(app, "POST", `/servers/${daAna.id}/invites`, bia.bearer)).statusCode, 404);
    assert.deepEqual((await convitesAtivos(app, ana.bearer, daAna.id)).map((c) => c.id), [conviteAna.id]);
    assert.deepEqual((await convitesAtivos(app, bia.bearer, daBia.id)).map((c) => c.id), [conviteBia.id]);
  });

  it("membro sem propriedade e servidor inexistente recebem a mesma resposta 404", async () => {
    const dona = await criarConta(app, "dona");
    const membro = await criarConta(app, "membro");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    assert.equal((await aceitar(app, membro.bearer, convite.code)).statusCode, 200);

    const inexistente = randomUUID();
    const respostas = [
      await pedir(app, "POST", `/servers/${servidor.id}/invites`, membro.bearer),
      await pedir(app, "GET", `/servers/${servidor.id}/invites`, membro.bearer),
      await revogar(app, membro.bearer, servidor.id, convite.id),
      await pedir(app, "POST", `/servers/${inexistente}/invites`, dona.bearer),
      await pedir(app, "GET", `/servers/${inexistente}/invites`, dona.bearer),
      await revogar(app, dona.bearer, servidor.id, randomUUID()),
    ];
    for (const r of respostas) {
      assert.equal(r.statusCode, 404, r.body);
      assert.deepEqual(r.json(), ERRO_NAO_ENCONTRADO);
    }
    assert.equal((await convitesAtivos(app, dona.bearer, servidor.id)).length, 1);
  });

  it("IDs fora do formato e corpo nas rotas administrativas recebem 400", async () => {
    const dona = await criarConta(app, "dona");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    const respostas = [
      await pedir(app, "POST", "/servers/nao-e-uuid/invites", dona.bearer),
      await pedir(app, "GET", `/servers/${servidor.id.toUpperCase()}/invites`, dona.bearer),
      await revogar(app, dona.bearer, servidor.id, "123"),
      await pedir(app, "POST", `/servers/${servidor.id}/invites`, dona.bearer, { expiresAt: "2099-01-01T00:00:00.000Z" }),
      await pedir(app, "POST", `/servers/${servidor.id}/invites/${convite.id}/revoke`, dona.bearer, { motivo: "x" }),
      await pedir(app, "POST", `/servers/${servidor.id}/invites`, dona.bearer, "[]"),
    ];
    for (const r of respostas) assert.equal(r.statusCode, 400, r.body);
    // {} vazio é aceito, mas validade enviada pelo cliente nunca.
    assert.equal((await pedir(app, "POST", `/servers/${servidor.id}/invites`, dona.bearer, {})).statusCode, 201);
    assert.equal((await convitesAtivos(app, dona.bearer, servidor.id)).length, 2);
  });
});

describe("convites: entrar no servidor", () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = await abrir();
  });
  afterEach(async () => {
    await app.close();
  });

  it("dois amigos entram pelo mesmo código, sem virar donos, e GET /servers acompanha", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const bia = await criarConta(app, "bia");
    const servidor = await novoServidor(app, dona.bearer, "Morro 🐸");
    const convite = await gerar(app, dona.bearer, servidor.id);
    assert.deepEqual(await minhaLista(app, ana.bearer), []);

    for (const amiga of [ana, bia]) {
      const r = await aceitar(app, amiga.bearer, convite.code);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.headers["cache-control"], "no-store");
      assert.deepEqual(r.json(), { server: { ...servidor, isOwner: false } });
      assert.deepEqual(await minhaLista(app, amiga.bearer), [{ ...servidor, isOwner: false }]);
    }
    assert.deepEqual(await minhaLista(app, dona.bearer), [servidor]);
    assert.deepEqual(membros(servidor.id), [dona.id, ana.id, bia.id].sort());
    assert.deepEqual(consultar("SELECT owner_id FROM servers"), [{ owner_id: dona.id }]);
  });

  it("falha ao incluir membro responde 500 sem expor o convite e permite nova tentativa", async (t) => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      banco.exec("CREATE TRIGGER falha_convite BEFORE INSERT ON server_members BEGIN SELECT RAISE(ABORT, 'falha simulada'); END");
      t.mock.method(console, "error", () => {});
      const resposta = await aceitar(app, ana.bearer, convite.code);
      assert.equal(resposta.statusCode, 500);
      assert.ok(!resposta.body.includes(convite.code) && !resposta.body.includes("falha simulada"));
      assert.deepEqual(membros(servidor.id), [dona.id]);
      banco.exec("DROP TRIGGER falha_convite");
      assert.equal((await aceitar(app, ana.bearer, convite.code)).statusCode, 200);
      assert.deepEqual(membros(servidor.id), [dona.id, ana.id].sort());
    } finally {
      banco.close();
    }
  });

  it("repetir a entrada devolve o mesmo resultado sem duplicar; o dono continua dono", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    const primeira = await aceitar(app, ana.bearer, convite.code);
    const segunda = await aceitar(app, ana.bearer, convite.code);
    assert.equal(segunda.statusCode, 200);
    assert.deepEqual(segunda.json(), primeira.json());
    const daDona = await aceitar(app, dona.bearer, convite.code);
    assert.deepEqual(daDona.json(), { server: servidor });
    assert.equal(membros(servidor.id).length, 2);
  });

  it("entradas simultâneas da mesma conta e de contas diferentes", async () => {
    const dona = await criarConta(app, "dona");
    const contas = await Promise.all(["conta_1", "conta_2", "conta_3"].map((nome) => criarConta(app, nome)));
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    const respostas = await Promise.all([
      ...Array.from({ length: 5 }, () => aceitar(app, contas[0]?.bearer, convite.code)),
      ...contas.slice(1).map((c) => aceitar(app, c.bearer, convite.code)),
    ]);
    for (const r of respostas) assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(membros(servidor.id), [dona.id, ...contas.map((c) => c.id)].sort());
  });

  it("código desconhecido, fora do formato, vencido ou revogado: a mesma resposta 404", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const servidor = await novoServidor(app, dona.bearer, "Comunidade Secreta");
    const vence = await gerar(app, dona.bearer, servidor.id);
    const revogado = await gerar(app, dona.bearer, servidor.id);
    assert.equal((await revogar(app, dona.bearer, servidor.id, revogado.id)).statusCode, 204);
    relogio = Date.parse(vence.expiresAt);

    const respostas = [
      await aceitar(app, ana.bearer, "A".repeat(32)),
      await aceitar(app, ana.bearer, "curto"),
      await aceitar(app, ana.bearer, vence.code),
      await aceitar(app, ana.bearer, revogado.code),
    ];
    for (const r of respostas) {
      assert.equal(r.statusCode, 404, r.body);
      assert.deepEqual(r.json(), ERRO_CONVITE);
      assert.ok(!r.body.includes("Secreta"));
    }
    assert.deepEqual(membros(servidor.id), [dona.id]);
  });

  it("vencimento exato: vale até 1 ms antes de expiresAt e deixa a lista no instante", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const bia = await criarConta(app, "bia");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    const fim = Date.parse(convite.expiresAt);

    relogio = fim - 1;
    assert.equal((await aceitar(app, ana.bearer, convite.code)).statusCode, 200);
    assert.equal((await convitesAtivos(app, dona.bearer, servidor.id)).length, 1);

    relogio = fim;
    assert.equal((await aceitar(app, bia.bearer, convite.code)).statusCode, 404);
    assert.deepEqual(await convitesAtivos(app, dona.bearer, servidor.id), []);
    // Quem entrou continua membro depois do vencimento.
    assert.deepEqual(await minhaLista(app, ana.bearer), [{ ...servidor, isOwner: false }]);
  });

  it("revogar impede novas entradas e preserva quem já entrou", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const bia = await criarConta(app, "bia");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    assert.equal((await aceitar(app, ana.bearer, convite.code)).statusCode, 200);
    assert.equal((await revogar(app, dona.bearer, servidor.id, convite.id)).statusCode, 204);
    assert.equal((await aceitar(app, bia.bearer, convite.code)).statusCode, 404);
    assert.deepEqual(await minhaLista(app, ana.bearer), [{ ...servidor, isOwner: false }]);
    assert.deepEqual(await minhaLista(app, bia.bearer), []);
  });

  it("trocar o @ preserva UUID, vínculo e propriedade", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    assert.equal((await aceitar(app, ana.bearer, convite.code)).statusCode, 200);

    assert.equal((await alterarPerfil(app, ana.bearer, { username: "ana_nova" })).statusCode, 200);
    assert.equal((await alterarPerfil(app, dona.bearer, { username: "dona_nova" })).statusCode, 200);
    const anaNova = await entrarComo(app, "ana_nova");
    const donaNova = await entrarComo(app, "dona_nova");
    assert.deepEqual(await minhaLista(app, anaNova), [{ ...servidor, isOwner: false }]);
    assert.deepEqual(await minhaLista(app, donaNova), [servidor]);
    assert.equal((await gerar(app, donaNova, servidor.id)).id.length, 36);
    assert.deepEqual(membros(servidor.id), [dona.id, ana.id].sort());
  });

  it("corpo inválido, campos extras ou identidade do cliente: 400", async () => {
    const dona = await criarConta(app, "dona");
    const ana = await criarConta(app, "ana");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    const convite = await gerar(app, dona.bearer, servidor.id);
    const respostas = [
      await pedir(app, "POST", "/invites/accept", ana.bearer, { code: convite.code, userId: dona.id }),
      await pedir(app, "POST", "/invites/accept", ana.bearer, { code: convite.code, isOwner: true }),
      await pedir(app, "POST", "/invites/accept", ana.bearer, { code: 123 }),
      await pedir(app, "POST", "/invites/accept", ana.bearer, {}),
      await pedir(app, "POST", "/invites/accept", ana.bearer, "[]"),
      await pedir(app, "POST", "/invites/accept", ana.bearer, "{"),
    ];
    for (const r of respostas) assert.equal(r.statusCode, 400, r.body);
    assert.deepEqual(membros(servidor.id), [dona.id]);
  });

  it("apagar o servidor apaga os convites dele", async () => {
    const dona = await criarConta(app, "dona");
    const servidor = await novoServidor(app, dona.bearer, "Morro");
    await gerar(app, dona.bearer, servidor.id);
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      banco.exec("PRAGMA foreign_keys = ON");
      banco.prepare("DELETE FROM servers WHERE id = ?").run(servidor.id);
    } finally {
      banco.close();
    }
    assert.deepEqual(consultar("SELECT id FROM server_invites"), []);
  });
});

describe("convites: sessão e limites", () => {
  it("sessão inválida ou de conta apagada recebe 401 em todas as rotas", async () => {
    const app = await abrir();
    try {
      const dona = await criarConta(app, "dona");
      const servidor = await novoServidor(app, dona.bearer, "Morro");
      const convite = await gerar(app, dona.bearer, servidor.id);
      const apagada = await criarConta(app, "apagada");
      const banco = new DatabaseSync(temporaria.caminhoBanco);
      try {
        banco.prepare("DELETE FROM users WHERE id = ?").run(apagada.id);
      } finally {
        banco.close();
      }
      for (const bearer of [undefined, "Bearer x.y.z", apagada.bearer]) {
        const respostas = [
          await pedir(app, "POST", `/servers/${servidor.id}/invites`, bearer),
          await pedir(app, "GET", `/servers/${servidor.id}/invites`, bearer),
          await pedir(app, "POST", `/servers/${servidor.id}/invites/${convite.id}/revoke`, bearer),
          await aceitar(app, bearer, convite.code),
        ];
        for (const r of respostas) {
          assert.equal(r.statusCode, 401, r.body);
          assert.equal(r.headers["cache-control"], "no-store");
        }
      }
      assert.equal((await convitesAtivos(app, dona.bearer, servidor.id)).length, 1);
    } finally {
      await app.close();
    }
  });

  it("limite de criação por conta: 429 com Retry-After, sem afetar outra conta", async () => {
    const app = await abrir({ limiteGeracaoConvites: { maximo: 2, janelaMs: 60_000 } });
    try {
      const ana = await criarConta(app, "ana");
      const bia = await criarConta(app, "bia");
      const daAna = await novoServidor(app, ana.bearer, "Da Ana");
      const daBia = await novoServidor(app, bia.bearer, "Da Bia");
      await gerar(app, ana.bearer, daAna.id);
      await gerar(app, ana.bearer, daAna.id);
      const bloqueada = await pedir(app, "POST", `/servers/${daAna.id}/invites`, ana.bearer);
      assert.equal(bloqueada.statusCode, 429, bloqueada.body);
      assert.ok(Number(bloqueada.headers["retry-after"]) > 0);
      assert.match((bloqueada.json() as { erro: string }).erro, /criação de convites/);
      assert.equal((await convitesAtivos(app, ana.bearer, daAna.id)).length, 2);
      await gerar(app, bia.bearer, daBia.id);
    } finally {
      await app.close();
    }
  });

  it("limite de entrada por conta conta tentativas erradas: 429 com Retry-After", async () => {
    const app = await abrir({ limiteEntradaConvite: { maximo: 3, janelaMs: 60_000 } });
    try {
      const dona = await criarConta(app, "dona");
      const ana = await criarConta(app, "ana");
      const bia = await criarConta(app, "bia");
      const servidor = await novoServidor(app, dona.bearer, "Morro");
      const convite = await gerar(app, dona.bearer, servidor.id);
      for (let i = 0; i < 3; i++) assert.equal((await aceitar(app, ana.bearer, "B".repeat(32))).statusCode, 404);
      const bloqueada = await aceitar(app, ana.bearer, convite.code);
      assert.equal(bloqueada.statusCode, 429, bloqueada.body);
      assert.ok(Number(bloqueada.headers["retry-after"]) > 0);
      assert.deepEqual(membros(servidor.id), [dona.id]);
      // Outra conta, mesmo IP: contador próprio.
      assert.equal((await aceitar(app, bia.bearer, convite.code)).statusCode, 200);
    } finally {
      await app.close();
    }
  });
});

describe("1.4.7a · convites com destinatário", () => {
  async function cenario() {
    const app = await abrir();
    try {
      const dona = await criarConta(app, "dona_direto");
      const amiga = await criarConta(app, "amiga_direto");
      const terceira = await criarConta(app, "fora_direto");
      const servidor = await novoServidor(app, dona.bearer, "Convite direto");
      const resposta = await pedir(app, "POST", "/friends/requests", dona.bearer, { username: "amiga_direto" });
      assert.equal(resposta.statusCode, 201);
      const amizade = resposta.json().request.id as string;
      const url = `/servers/${servidor.id}/invites`;
      return { app, dona, amiga, terceira, amizade, url, servidor };
    } catch (erro) {
      await app.close();
      throw erro;
    }
  }

  it("valida amizade, dono e destinatário; duplicata concorrente gera um convite e aceite concorrente um vínculo", async () => {
    const { app, dona, amiga, terceira, amizade, url, servidor } = await cenario();
    try {
      const enviar = (bearer = dona.bearer, recipientId = amiga.id) => pedir(app, "POST", url, bearer, { recipientId });
      assert.equal((await enviar()).statusCode, 404);
      assert.equal((await pedir(app, "POST", `/friends/requests/${amizade}/accept`, amiga.bearer)).statusCode, 204);
      assert.equal((await enviar(terceira.bearer)).statusCode, 404);
      assert.equal((await enviar(dona.bearer, terceira.id)).statusCode, 404);
      const respostas = await Promise.all([enviar(), enviar()]);
      assert.deepEqual(respostas.map((r) => r.statusCode).sort(), [201, 404]);
      const convite = respostas.find((r) => r.statusCode === 201)?.json().invite;
      assert.equal(convite.recipientId, amiga.id);
      assert.equal(convite.code, undefined);
      assert.deepEqual(await convitesAtivos(app, dona.bearer, servidor.id), [convite]);
      const lerDm = (bearer: string) => pedir(app, "GET", `/friends/${amizade}/invites`, bearer);
      assert.deepEqual((await lerDm(terceira.bearer)).json(), { invites: [] });
      assert.deepEqual((await lerDm(dona.bearer)).json(), { invites: [] });
      assert.deepEqual((await lerDm(amiga.bearer)).json().invites, [{
        id: convite.id, serverId: servidor.id, serverName: servidor.name, expiresAt: convite.expiresAt, joined: false,
      }]);
      const aceitarDireto = (bearer: string, inviteId = convite.id) => pedir(app, "POST", "/invites/direct/accept", bearer, { inviteId });
      const codigo = await gerar(app, dona.bearer, servidor.id);
      assert.equal((await aceitarDireto(amiga.bearer, codigo.id)).statusCode, 404);
      assert.deepEqual((await aceitarDireto(terceira.bearer)).json(), ERRO_CONVITE);
      assert.deepEqual((await aceitarDireto(dona.bearer)).json(), ERRO_CONVITE);
      for (const r of await Promise.all([aceitarDireto(amiga.bearer), aceitarDireto(amiga.bearer)])) {
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().server.isOwner, false);
      }
      assert.deepEqual((await listarServidores(app, amiga.bearer)).json().servers.map((s: Servidor) => s.id), [servidor.id]);
      assert.equal((await enviar()).statusCode, 404);
      assert.equal((await lerDm(amiga.bearer)).json().invites[0].joined, true);
    } finally {
      await app.close();
    }
  });

  it("nega convite direto vencido, revogado ou de amizade encerrada por bloqueio", async () => {
    const { app, dona, amiga, amizade, url } = await cenario();
    try {
      assert.equal((await pedir(app, "POST", `/friends/requests/${amizade}/accept`, amiga.bearer)).statusCode, 204);
      async function enviar() {
        const r = await pedir(app, "POST", url, dona.bearer, { recipientId: amiga.id });
        assert.equal(r.statusCode, 201);
        return r.json().invite.id as string;
      }
      const aceitarDireto = (inviteId: string) => pedir(app, "POST", "/invites/direct/accept", amiga.bearer, { inviteId });
      const vencido = await enviar();
      relogio += DURACAO_CONVITE_MS;
      assert.equal((await aceitarDireto(vencido)).statusCode, 404);
      const revogado = await enviar();
      assert.equal((await pedir(app, "POST", `${url}/${revogado}/revoke`, dona.bearer)).statusCode, 204);
      assert.equal((await aceitarDireto(revogado)).statusCode, 404);
      const lerDm = () => pedir(app, "GET", `/friends/${amizade}/invites`, amiga.bearer);
      assert.deepEqual((await lerDm()).json().invites, []);
      const bloqueado = await enviar();
      assert.equal((await lerDm()).json().invites.length, 1);
      assert.equal((await pedir(app, "POST", `/friends/${amizade}/block`, amiga.bearer)).statusCode, 204);
      assert.equal((await aceitarDireto(bloqueado)).statusCode, 404);
      assert.deepEqual((await lerDm()).json().invites, []);
      assert.equal((await pedir(app, "POST", url, dona.bearer, { recipientId: amiga.id })).statusCode, 404);
    } finally {
      await app.close();
    }
  });
});
