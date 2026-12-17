// 1.1d.1 · Perfil de texto: GET e PATCH /auth/me/profile, migração das
// contas antigas e troca do @ (que é o próprio username do login).
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import { gerarHashSenha } from "../src/auth/senha.ts";
import { PASTA_MIGRACOES } from "../src/caminhos.ts";
import { ORIGENS_DO_APP } from "../src/cors.ts";
import {
  alterarPerfil,
  cadastrar,
  CHAVE_TESTE,
  consultarConta,
  consultarPerfil,
  criarPastaTemporaria,
  entrar,
  lerPayloadDoToken,
  SENHA_FICTICIA,
  type PastaTemporaria,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_SESSAO = { erro: "Sessão inválida ou expirada." };

interface Conta {
  id: string;
  username: string;
  createdAt: string;
}

function abrir(caminhoBanco: string): Promise<FastifyInstance> {
  return construirApp({ caminhoBanco, chaveJwt: CHAVE_TESTE, limiteCadastro: LIMITE_FOLGADO, limiteLogin: LIMITE_FOLGADO });
}

async function criarConta(app: FastifyInstance, username: string): Promise<{ conta: Conta; bearer: string }> {
  const r = await cadastrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(r.statusCode, 201, r.body);
  const login = await entrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(login.statusCode, 200, login.body);
  return { conta: (r.json() as { user: Conta }).user, bearer: `Bearer ${(login.json() as { accessToken: string }).accessToken}` };
}

function perfil(r: LightMyRequestResponse): { username: string; displayName: string; bio: string } {
  return (r.json() as { profile: { username: string; displayName: string; bio: string } }).profile;
}

function linhaDoBanco(caminhoBanco: string, id: string): Record<string, unknown> | undefined {
  const banco = new DatabaseSync(caminhoBanco);
  try {
    const linha = banco.prepare("SELECT username, display_name, bio, password_hash, created_at FROM users WHERE id = ?").get(id);
    return linha === undefined ? undefined : { ...linha };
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

// Banco como a versão 1.1c deixava: só a primeira migração aplicada, registrada
// do mesmo jeito que o Drizzle registra.
async function bancoDaVersaoAnterior(caminhoBanco: string, conta: Conta): Promise<string> {
  const diario = JSON.parse(readFileSync(path.join(PASTA_MIGRACOES, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const primeira = diario.entries[0]!;
  const sql = readFileSync(path.join(PASTA_MIGRACOES, `${primeira.tag}.sql`), "utf8");
  const hash = await gerarHashSenha(SENHA_FICTICIA);
  const banco = new DatabaseSync(caminhoBanco);
  try {
    for (const comando of sql.split("--> statement-breakpoint")) banco.exec(comando);
    banco.exec('CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
    banco
      .prepare('INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)')
      .run(createHash("sha256").update(sql).digest("hex"), String(primeira.when));
    banco
      .prepare("INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(conta.id, conta.username, hash, conta.createdAt);
  } finally {
    banco.close();
  }
  return hash;
}

describe("perfil: migração e persistência", () => {
  let temporaria: PastaTemporaria;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
  });

  afterEach(async () => {
    await temporaria.remover();
  });

  it("conta antiga ganha nome de exibição igual ao @ e bio vazia, sem perder id, data, hash ou login", async () => {
    const antiga: Conta = { id: randomUUID(), username: "conta_antiga", createdAt: "2026-12-01T10:00:00.000Z" };
    const hashAntes = await bancoDaVersaoAnterior(temporaria.caminhoBanco, antiga);

    const app = await abrir(temporaria.caminhoBanco);
    try {
      assert.deepEqual(linhaDoBanco(temporaria.caminhoBanco, antiga.id), {
        username: "conta_antiga",
        display_name: "conta_antiga",
        bio: "",
        password_hash: hashAntes,
        created_at: antiga.createdAt,
      });
      const login = await entrar(app, { username: "conta_antiga", password: SENHA_FICTICIA });
      assert.equal(login.statusCode, 200, login.body);
      const bearer = `Bearer ${(login.json() as { accessToken: string }).accessToken}`;
      assert.deepEqual((await consultarConta(app, bearer)).json(), { user: antiga });
      assert.deepEqual(perfil(await consultarPerfil(app, bearer)), { username: "conta_antiga", displayName: "conta_antiga", bio: "" });
      const repetida = await cadastrar(app, { username: "Conta_Antiga", password: SENHA_FICTICIA });
      assert.equal(repetida.statusCode, 409, "o UNIQUE continua valendo");
    } finally {
      await app.close();
    }
  });

  it("cadastro novo começa com o @ como nome de exibição; mudar só o @ preserva o nome", async () => {
    const app = await abrir(temporaria.caminhoBanco);
    try {
      const { bearer } = await criarConta(app, "Conta_Nova");
      assert.deepEqual(perfil(await consultarPerfil(app, bearer)), { username: "conta_nova", displayName: "conta_nova", bio: "" });
      const r = await alterarPerfil(app, bearer, { username: "outro_nome" });
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(perfil(r), { username: "outro_nome", displayName: "conta_nova", bio: "" });
    } finally {
      await app.close();
    }
  });

  it("o perfil continua igual depois de fechar e reabrir o banco, sem repetir migrações", async () => {
    let app = await abrir(temporaria.caminhoBanco);
    let bearer: string;
    try {
      ({ bearer } = await criarConta(app, "conta_persiste"));
      const r = await alterarPerfil(app, bearer, { displayName: "Sapo Cururu 🐸", bio: "linha 1\nlinha 2" });
      assert.equal(r.statusCode, 200, r.body);
    } finally {
      await app.close();
    }
    app = await abrir(temporaria.caminhoBanco);
    try {
      // A chave de teste é fixa: o mesmo token vale na nova instância.
      assert.deepEqual(perfil(await consultarPerfil(app, bearer)), {
        username: "conta_persiste",
        displayName: "Sapo Cururu 🐸",
        bio: "linha 1\nlinha 2",
      });
    } finally {
      await app.close();
    }
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      const { total } = banco.prepare("SELECT COUNT(*) AS total FROM __drizzle_migrations").get() as { total: number };
      assert.equal(total, 2);
    } finally {
      banco.close();
    }
  });
});

describe("GET e PATCH /auth/me/profile", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;
  let conta: Conta;
  let bearer: string;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await abrir(temporaria.caminhoBanco);
    ({ conta, bearer } = await criarConta(app, "conta_perfil"));
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  async function patchOk(corpo: unknown): Promise<{ username: string; displayName: string; bio: string }> {
    const r = await alterarPerfil(app, bearer, corpo);
    assert.equal(r.statusCode, 200, `${JSON.stringify(corpo)}: ${r.body}`);
    return perfil(r);
  }

  async function patch400(corpo: unknown, rotulo = JSON.stringify(corpo)): Promise<void> {
    const antes = linhaDoBanco(temporaria.caminhoBanco, conta.id);
    const r = await alterarPerfil(app, bearer, corpo);
    assert.equal(r.statusCode, 400, `${rotulo}: ${r.body}`);
    assert.equal(typeof (r.json() as { erro: unknown }).erro, "string");
    assert.deepEqual(linhaDoBanco(temporaria.caminhoBanco, conta.id), antes, `${rotulo}: nada muda`);
  }

  it("GET devolve só o perfil, sem cache, sem id, hash ou token", async () => {
    const r = await consultarPerfil(app, bearer);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.headers["cache-control"], "no-store");
    assert.deepEqual(r.json(), { profile: { username: "conta_perfil", displayName: "conta_perfil", bio: "" } });
    assert.ok(!r.body.includes(conta.id) && !r.body.includes("$argon2") && !/hash/i.test(r.body));
  });

  it("PATCH parcial muda só o campo enviado", async () => {
    assert.deepEqual(await patchOk({ bio: "Olá" }), { username: "conta_perfil", displayName: "conta_perfil", bio: "Olá" });
    assert.deepEqual(await patchOk({ displayName: "Nome" }), { username: "conta_perfil", displayName: "Nome", bio: "Olá" });
    assert.deepEqual(await patchOk({ bio: "" }), { username: "conta_perfil", displayName: "Nome", bio: "" }, "bio apagada");
    const r = await alterarPerfil(app, bearer, { bio: "x" });
    assert.equal(r.headers["cache-control"], "no-store");
  });

  it("nome de exibição: trim, acentos, emoji, repetições e 64 pontos de código", async () => {
    assert.equal((await patchOk({ displayName: "  Ação Çapo  " })).displayName, "Ação Çapo");
    assert.equal((await patchOk({ displayName: "a" })).displayName, "a");
    assert.equal((await patchOk({ displayName: "🐸".repeat(64) })).displayName, "🐸".repeat(64));
    assert.equal((await patchOk({ displayName: "aaaa    aaaa" })).displayName, "aaaa    aaaa");
    // Família com ZWJ: 5 pontos de código, aceita.
    assert.equal((await patchOk({ displayName: "👨‍👩‍👧" })).displayName, "👨‍👩‍👧");
    assert.equal((await patchOk({ displayName: "<b>oi</b> & 'x'" })).displayName, "<b>oi</b> & 'x'", "texto simples, sem HTML");
  });

  it("nome de exibição inválido: vazio, longo, quebra de linha e controles", async () => {
    for (const displayName of ["", "   ", "🐸".repeat(65), "a".repeat(65), "linha\nduas", "a\rb", "tab\taqui", "nulo\u0000", "c1\u0085", "a\u2028b", "a\u2029b", "bidi\u202Eoi", "iso\u2066oi"]) {
      await patch400({ displayName }, JSON.stringify(displayName));
    }
  });

  it("recusa nomes só com invisíveis e controles de direção nos dois campos", async () => {
    for (const displayName of ["\u200B", "\u200D \uFE0F", "\u2800", "\u2060"]) {
      await patch400({ displayName }, "nome sem conteúdo visível");
    }
    for (const marca of ["\u061C", "\u200E", "\u200F"]) {
      await patch400({ displayName: "Ana" + marca }, "controle de direção no nome");
      await patch400({ bio: "Oi" + marca }, "controle de direção na bio");
    }
    assert.equal((await patchOk({ displayName: "آنا 👩‍💻" })).displayName, "آنا 👩‍💻");
  });

  it("bio: quebras de linha, vazia, 500 pontos de código e HTML como texto", async () => {
    assert.equal((await patchOk({ bio: "um\ndois\r\ntrês\tfim" })).bio, "um\ndois\r\ntrês\tfim");
    assert.equal((await patchOk({ bio: "🐸".repeat(500) })).bio, "🐸".repeat(500));
    assert.equal((await patchOk({ bio: "<script>alert(1)</script>" })).bio, "<script>alert(1)</script>");
    assert.equal((await patchOk({ bio: "" })).bio, "");
    for (const bio of ["🐸".repeat(501), "a".repeat(501), "sino\u0007", "nulo\u0000", "esc\u001b[31m", "bidi\u202Eoi"]) {
      await patch400({ bio }, JSON.stringify(bio).slice(0, 40));
    }
  });

  it("Unicode quebrado é recusado nos dois campos", async () => {
    await patch400('{"displayName":"meio \\ud83d emoji"}', "nome com surrogate solto");
    await patch400('{"bio":"fim \\udc38"}', "bio com surrogate solto");
  });

  it("recusa corpo e tipos errados, sem coerção nem remoção silenciosa", async () => {
    const casos: unknown[] = [
      {},
      [],
      { id: randomUUID(), bio: "x" },
      { userId: conta.id },
      { bio: "x", extra: 1 },
      { bio: null },
      { displayName: 7 },
      { username: ["conta_x"] },
      { bio: { texto: "x" } },
      { displayName: true },
      { username: "@conta_x" },
      { username: "Kai" + "K" },
      { username: "ab" },
      { username: "a".repeat(33) },
      { username: "acentuação" },
    ];
    for (const corpo of casos) await patch400(corpo);
    await patch400("null", "corpo null");
    await patch400('"texto"', "corpo texto");
  });

  it("um campo inválido impede a mudança dos outros", async () => {
    await patch400({ displayName: "Válido", bio: "\u0007" });
    await patch400({ username: "novo_valido", displayName: "" });
  });

  it("@ ocupado dá 409, inclusive com outra caixa, e nada muda", async () => {
    await criarConta(app, "ocupado");
    const antes = linhaDoBanco(temporaria.caminhoBanco, conta.id);
    for (const username of ["ocupado", "OCUPADO", " Ocupado "]) {
      const r = await alterarPerfil(app, bearer, { username, displayName: "Não pode mudar", bio: "nem isto" });
      assert.equal(r.statusCode, 409, r.body);
      assert.deepEqual(r.json(), { erro: "Esse @ já está em uso. Escolha outro." });
    }
    assert.deepEqual(linhaDoBanco(temporaria.caminhoBanco, conta.id), antes);
  });

  it("o próprio @ em outra caixa não é conflito", async () => {
    assert.equal((await patchOk({ username: "CONTA_PERFIL" })).username, "conta_perfil");
  });

  it("duas contas pedindo o mesmo @ ao mesmo tempo: uma consegue, a outra recebe 409", async () => {
    const outra = await criarConta(app, "conta_rival");
    const respostas = await Promise.all([
      alterarPerfil(app, bearer, { username: "disputado" }),
      alterarPerfil(app, outra.bearer, { username: "Disputado" }),
    ]);
    assert.deepEqual(respostas.map((r) => r.statusCode).sort(), [200, 409]);
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      const { total } = banco.prepare("SELECT COUNT(*) AS total FROM users WHERE username = 'disputado'").get() as { total: number };
      assert.equal(total, 1);
    } finally {
      banco.close();
    }
  });

  it("só muda a conta da sessão; outra conta fica intacta", async () => {
    const outra = await criarConta(app, "conta_alheia");
    const antes = linhaDoBanco(temporaria.caminhoBanco, outra.conta.id);
    await patch400({ id: outra.conta.id, bio: "invasão" });
    await patchOk({ bio: "minha bio" });
    assert.deepEqual(linhaDoBanco(temporaria.caminhoBanco, outra.conta.id), antes);
    assert.equal(perfil(await consultarPerfil(app, outra.bearer)).bio, "");
  });

  it("trocar o @: a sessão vê o novo, o login antigo falha e o novo entra na mesma conta", async () => {
    const r = await alterarPerfil(app, bearer, { username: "Nome_Novo" });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(perfil(r).username, "nome_novo");
    assert.deepEqual((await consultarConta(app, bearer)).json(), { user: { ...conta, username: "nome_novo" } });

    const antigo = await entrar(app, { username: "conta_perfil", password: SENHA_FICTICIA });
    assert.equal(antigo.statusCode, 401);
    const novo = await entrar(app, { username: "NOME_NOVO", password: SENHA_FICTICIA });
    assert.equal(novo.statusCode, 200, novo.body);
    const corpo = novo.json() as { accessToken: string; user: Conta };
    assert.deepEqual(corpo.user, { ...conta, username: "nome_novo" });
    assert.equal(lerPayloadDoToken(corpo.accessToken).sub, conta.id);

    // O token antigo continua valendo até o prazo original (15 min).
    const payload = lerPayloadDoToken(bearer.slice(7));
    assert.equal((payload.exp as number) - (payload.iat as number), 900);
    assert.equal((await consultarPerfil(app, bearer)).statusCode, 200);

    // O nome antigo fica livre para outra pessoa.
    const reuso = await cadastrar(app, { username: "conta_perfil", password: SENHA_FICTICIA });
    assert.equal(reuso.statusCode, 201);
  });

  it("sessão inválida ou conta apagada: 401 sem tocar no banco", async () => {
    const antes = linhaDoBanco(temporaria.caminhoBanco, conta.id);
    for (const autorizacao of [undefined, "Bearer a.b.c", "Basic abc", bearer.replace("Bearer ", "Bearer x")]) {
      assertSessaoInvalida(await consultarPerfil(app, autorizacao), `GET ${autorizacao}`);
      assertSessaoInvalida(await alterarPerfil(app, autorizacao, { bio: "x" }), `PATCH ${autorizacao}`);
    }
    // O token é conferido antes do corpo.
    assertSessaoInvalida(await alterarPerfil(app, undefined, { extra: 1 }), "PATCH inválido sem token");
    assert.deepEqual(linhaDoBanco(temporaria.caminhoBanco, conta.id), antes);

    const banco = new DatabaseSync(temporaria.caminhoBanco);
    banco.prepare("DELETE FROM users WHERE id = ?").run(conta.id);
    banco.close();
    assertSessaoInvalida(await consultarPerfil(app, bearer), "GET conta apagada");
    assertSessaoInvalida(await alterarPerfil(app, bearer, { bio: "x" }), "PATCH conta apagada");
  });

  it("erro interno do banco vira 500 genérico, não conflito", async (t) => {
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    banco.exec("CREATE TRIGGER falha_de_teste BEFORE UPDATE ON users BEGIN SELECT RAISE(ABORT, 'falha de teste'); END");
    banco.close();
    t.mock.method(console, "error", () => {});
    const r = await alterarPerfil(app, bearer, { username: "qualquer" });
    assert.equal(r.statusCode, 500);
    assert.ok(!r.body.includes("falha de teste") && !r.body.includes("users"));
  });

  it("corpo grande demais dá 413", async () => {
    const r = await alterarPerfil(app, bearer, { bio: "a".repeat(17 * 1024) });
    assert.equal(r.statusCode, 413);
  });

  for (const origem of ORIGENS_DO_APP) {
    it(`preflight e PATCH de ${origem}: liberados com Authorization e JSON, sem cookies`, async () => {
      const pre = await app.inject({
        method: "OPTIONS",
        url: "/auth/me/profile",
        headers: {
          origin: origem,
          "access-control-request-method": "PATCH",
          "access-control-request-headers": "authorization,content-type",
        },
      });
      assert.equal(pre.statusCode, 204);
      assert.equal(pre.headers["access-control-allow-origin"], origem);
      assert.equal(pre.headers["access-control-allow-methods"], "GET, POST, PATCH");
      assert.equal(pre.headers["access-control-allow-headers"], "Content-Type, Authorization");
      assert.equal(pre.headers["access-control-allow-credentials"], undefined);

      const r = await alterarPerfil(app, bearer, { bio: "via app" }, { origin: origem });
      assert.equal(r.statusCode, 200);
      assert.equal(r.headers["access-control-allow-origin"], origem);
    });
  }

  it("origem externa não recebe CORS no preflight do PATCH", async () => {
    const pre = await app.inject({
      method: "OPTIONS",
      url: "/auth/me/profile",
      headers: { origin: "https://exemplo.com", "access-control-request-method": "PATCH" },
    });
    assert.equal(pre.headers["access-control-allow-origin"], undefined);
  });
});
