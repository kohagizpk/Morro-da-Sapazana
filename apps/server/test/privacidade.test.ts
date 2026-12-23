import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { construirApp } from "../src/app.ts";
import { cadastrar, consultarConta, criarPastaTemporaria, criarServidor, entrar, SENHA_FICTICIA } from "./ajudantes.ts";

const dados = { password: SENHA_FICTICIA, confirmation: "EXCLUIR" };
async function preparar(t: import("node:test").TestContext) {
  const pasta = await criarPastaTemporaria();
  const app = await construirApp({ caminhoBanco: pasta.caminhoBanco });
  const banco = new DatabaseSync(pasta.caminhoBanco);
  t.after(async () => {
    banco.close();
    await app.close();
    await pasta.remover();
  });
  async function conta(username: string) {
    const corpo = { username, password: SENHA_FICTICIA };
    assert.equal((await cadastrar(app, corpo)).statusCode, 201);
    return `Bearer ${(await entrar(app, corpo)).json().accessToken}`;
  }
  const apagar = (authorization: string, payload: object = dados) => app.inject({
    method: "POST", url: "/auth/me/delete", headers: { authorization }, payload,
  });
  const dona = await conta("dona");
  const outra = await conta("outra");
  const servidor = (await criarServidor(app, dona, { name: "Comunidade" })).json().server.id;
  return { app, banco, dona, outra, servidor, apagar, caminhoBanco: pasta.caminhoBanco };
}

test("exclusão exige sessão, corpo exato, confirmação e senha, limita tentativas por conta", async t => {
  const { app, apagar, dona, outra } = await preparar(t);
  assert.equal((await apagar("Bearer invalido")).statusCode, 401);
  assert.equal((await apagar(dona, { ...dados, id: "outra" })).statusCode, 400);
  assert.equal((await apagar(dona, { ...dados, confirmation: "" })).statusCode, 400);
  for (let i = 0; i < 3; i++) assert.equal((await apagar(dona, { ...dados, password: "incorreta" })).statusCode, 403);
  const bloqueio = await apagar(dona);
  assert.equal(bloqueio.statusCode, 429);
  assert.ok(bloqueio.headers["retry-after"]);
  assert.equal((await apagar(outra)).statusCode, 204);
  assert.equal((await consultarConta(app, dona)).statusCode, 200);
});

test("exclusão de dono passa a comunidade ao membro mais antigo e apaga as que só tinham a dona", async t => {
  const { app, banco, apagar, dona, outra, servidor } = await preparar(t);
  const terceira = `Bearer ${(await (async () => {
    const corpo = { username: "terceira", password: SENHA_FICTICIA };
    await cadastrar(app, corpo);
    return (await entrar(app, corpo)).json().accessToken;
  })())}`;
  await criarServidor(app, dona, { name: "Só meu" });
  // outra entra antes de terceira: é a herdeira.
  for (const nome of ["outra", "terceira"]) {
    banco.prepare("INSERT INTO server_members (server_id, user_id) SELECT ?, id FROM users WHERE username = ?").run(servidor, nome);
  }
  const dono = () => (banco.prepare("SELECT u.username FROM servers s JOIN users u ON u.id = s.owner_id WHERE s.id = ?").get(servidor) as { username: string } | undefined)?.username;

  assert.equal((await apagar(dona)).statusCode, 204);
  assert.equal((await consultarConta(app, dona)).statusCode, 401);
  assert.deepEqual(banco.prepare("SELECT name FROM servers").all().map((l) => (l as { name: string }).name), ["Comunidade"]);
  assert.equal(dono(), "outra");
  const lista = await app.inject({ method: "GET", url: "/servers", headers: { authorization: outra } });
  assert.equal(lista.json().servers[0].isOwner, true);

  // A herdeira também consegue sair: a comunidade segue para a próxima.
  assert.equal((await apagar(outra)).statusCode, 204);
  assert.equal(dono(), "terceira");
  assert.equal((await apagar(terceira)).statusCode, 204);
  for (const tabela of ["servers", "server_members", "users"]) {
    assert.equal(banco.prepare(`SELECT * FROM ${tabela}`).all().length, 0);
  }
});

test("falha na exclusão desfaz remoção e herança de comunidade", async t => {
  const { app, banco, apagar, dona, servidor } = await preparar(t);
  t.mock.method(console, "error", () => {});
  await criarServidor(app, dona, { name: "Só meu" });
  banco.prepare("INSERT INTO server_members (server_id, user_id) SELECT ?, id FROM users WHERE username = 'outra'").run(servidor);
  banco.exec("CREATE TRIGGER falha BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT,'teste'); END");
  assert.equal((await apagar(dona)).statusCode, 500);
  assert.equal(banco.prepare("SELECT id FROM servers").all().length, 2);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM servers s JOIN users u ON u.id = s.owner_id WHERE u.username = 'dona'").get()?.n, 2);
});

test("limpeza na abertura mantém ativos e revogados recentes, elimina inativos antigos", async t => {
  const { banco, servidor, caminhoBanco } = await preparar(t);
  const inserir = banco.prepare("INSERT INTO server_invites (id, server_id, code_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)");
  const data = (dias: number) => new Date(Date.now() + dias * 86400000).toISOString();
  for (const [id, fim, revogado] of [["ativo", 1, null], ["velho", -9, null], ["revogado", 1, -9], ["recente", 1, 0]] as const) {
    inserir.run(id, servidor, id, data(-10), data(fim), revogado === null ? null : data(revogado));
  }
  const outro = await construirApp({ caminhoBanco });
  try {
    await outro.ready();
    assert.deepEqual(banco.prepare("SELECT id FROM server_invites ORDER BY id").all().map(x => x.id), ["ativo", "recente"]);
  } finally { await outro.close(); }
});

test("limites de volume impedem novos registros e mantêm as permissões", async t => {
  const { banco, app, servidor, dona, outra } = await preparar(t);
  banco.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<49)
    INSERT INTO servers SELECT 's'||i, 's'||i, users.id, '2026' FROM n, users WHERE username='dona'`);
  assert.equal((await criarServidor(app, dona, { name: "extra" })).statusCode, 403);
  assert.equal((await criarServidor(app, outra, { name: "outra" })).statusCode, 201);
  banco.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<200)
    INSERT INTO server_channels (id, server_id, name, created_at) SELECT 'c'||i, ?, 'c'||i, '2026' FROM n`).run(servidor);
  const canal = (authorization: string) => app.inject({ method: "POST", url: `/servers/${servidor}/channels`,
    headers: { authorization }, payload: { name: "extra" } });
  assert.equal((await canal(dona)).statusCode, 403);
  assert.equal((await canal(outra)).statusCode, 404);
  const convite = await app.inject({ method: "POST", url: `/servers/${servidor}/invites`, headers: { authorization: dona } });
  banco.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<499)
    INSERT INTO users SELECT 'u'||i, 'u'||i, 'teste', '2026', 'teste', '' FROM n`);
  banco.prepare("INSERT INTO server_members (server_id, user_id) SELECT ?,id FROM users WHERE username LIKE 'u%'").run(servidor);
  const aceitar = (authorization: string) => app.inject({ method: "POST", url: "/invites/accept",
    headers: { authorization }, payload: { code: convite.json().invite.code } });
  assert.equal((await aceitar(outra)).statusCode, 404);
  assert.equal((await aceitar(dona)).statusCode, 200);
  assert.equal(banco.prepare("SELECT * FROM server_members WHERE server_id=?").all(servidor).length, 500);
});

test("limites por conta e operação contam conflitos e informam Retry-After", async t => {
  const { app, servidor, dona, outra } = await preparar(t);
  for (const [url, total] of [["/servers", 29], [`/servers/${servidor}/channels`, 60], ["/auth/me/profile", 60]] as const) {
    const perfil = url === "/auth/me/profile";
    const enviar = (authorization: string) => app.inject({ method: perfil ? "PATCH" : "POST", url,
      headers: { authorization }, payload: perfil ? { username: "outra" } : {} });
    for (let i = 0; i < total; i++) assert.equal((await enviar(dona)).statusCode, perfil ? 409 : 400);
    const resposta = await enviar(dona);
    assert.equal(resposta.statusCode, 429);
    assert.ok(resposta.headers["retry-after"]);
    assert.notEqual((await enviar(outra)).statusCode, 429);
  }
});

test("a cópia dos dados traz o que a conta escreveu e nada do que os outros escreveram", async t => {
  const { app, banco, dona, outra, servidor } = await preparar(t);
  const id = (nome: string) => (banco.prepare("SELECT id FROM users WHERE username = ?").get(nome) as { id: string }).id;
  const agora = new Date().toISOString();
  banco.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(servidor, id("outra"));
  banco.prepare("INSERT INTO server_channels (id, server_id, name, created_at) VALUES ('c1', ?, 'geral', ?)").run(servidor, agora);
  banco.prepare("INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, accepted_at) VALUES ('a1', ?, ?, 'accepted', ?, ?)").run(id("outra"), id("dona"), agora, agora);
  for (const [tabela, canal] of [["channel_messages", "c1"], ["direct_messages", "a1"]] as const) {
    for (const nome of ["dona", "outra"]) {
      banco.prepare(`INSERT INTO ${tabela} (id, channel_id, author_id, client_message_id, text, created_at) VALUES (?, ?, ?, 'x', ?, ?)`)
        .run(`${tabela}-${nome}`, canal, id(nome), `texto de ${nome}`, agora);
    }
  }
  const pedir = (authorization: string) => app.inject({ url: "/auth/me/data", headers: { authorization } });
  assert.equal((await pedir("Bearer invalido")).statusCode, 401);
  const resposta = await pedir(dona);
  assert.equal(resposta.statusCode, 200);
  assert.ok(!/password|argon2|hash/i.test(resposta.body));
  assert.ok(!resposta.body.includes("texto de outra"));
  const copia = resposta.json();
  assert.equal(copia.account.username, "dona");
  assert.equal(copia.servers[0].isOwner, true);
  assert.deepEqual(copia.friendships.map((a: { username: string; requestedByMe: boolean }) => [a.username, a.requestedByMe]), [["outra", false]]);
  assert.deepEqual(copia.channelMessages, [{ server: "Comunidade", channel: "geral", text: "texto de dona", media: null, createdAt: agora }]);
  assert.deepEqual(copia.directMessages, [{ with: "outra", text: "texto de dona", media: null, createdAt: agora }]);
  assert.deepEqual((await pedir(outra)).json().directMessages[0].with, "dona");
});
