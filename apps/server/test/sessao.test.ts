import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import {
  agoraEmSegundos,
  cadastrar,
  CHAVE_TESTE,
  consultarConta,
  criarPastaTemporaria,
  entrar,
  montarToken,
  SENHA_FICTICIA,
  type PastaTemporaria,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_SESSAO = { erro: "Sessão inválida ou expirada." };

function assertSessaoInvalida(resposta: LightMyRequestResponse, rotulo: string): void {
  assert.equal(resposta.statusCode, 401, `${rotulo}: ${resposta.body}`);
  assert.equal(resposta.body, JSON.stringify(ERRO_SESSAO), rotulo);
  assert.equal(resposta.headers["www-authenticate"], "Bearer", rotulo);
  assert.equal(resposta.headers["cache-control"], "no-store", rotulo);
}

describe("GET /auth/me", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;
  let conta: { id: string; username: string; createdAt: string };
  let tokenValido: string;

  // Claims corretas para um token montado à mão (válido por 15 minutos a partir de agora).
  function claimsValidas(): Record<string, unknown> {
    const iat = agoraEmSegundos();
    return { sub: conta.id, iss: "sapazana-server", aud: "sapazana-desktop", iat, exp: iat + 900 };
  }

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
    });
    const r = await cadastrar(app, { username: "teste_sessao", password: SENHA_FICTICIA });
    conta = (r.json() as { user: typeof conta }).user;
    const login = await entrar(app, { username: "teste_sessao", password: SENHA_FICTICIA });
    tokenValido = (login.json() as { accessToken: string }).accessToken;
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  describe("sessão válida", () => {
    it("responde 200 só com o usuário, sem devolver o token", async () => {
      const r = await consultarConta(app, `Bearer ${tokenValido}`);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.headers["cache-control"], "no-store");
      assert.deepEqual(r.json(), { user: conta });
      assert.ok(!r.body.includes(tokenValido), "o token não volta na resposta");
      assert.ok(!r.body.includes("$argon2") && !/hash/i.test(r.body));
    });

    it("aceita o esquema Bearer escrito em minúsculas", async () => {
      assert.equal((await consultarConta(app, `bearer ${tokenValido}`)).statusCode, 200);
    });

    it("aceita um token montado com as claims e a chave certas (controle dos testes)", async () => {
      const r = await consultarConta(app, `Bearer ${montarToken(claimsValidas())}`);
      assert.equal(r.statusCode, 200, r.body);
    });

    it("lê os dados atuais do banco a cada consulta", async () => {
      const banco = new DatabaseSync(temporaria.caminhoBanco);
      banco.prepare("UPDATE users SET username = ? WHERE id = ?").run("teste_renomeado", conta.id);
      banco.close();
      const r = await consultarConta(app, `Bearer ${tokenValido}`);
      assert.equal(r.statusCode, 200);
      assert.equal((r.json() as { user: { username: string } }).user.username, "teste_renomeado");
    });
  });

  describe("sessão ausente ou malformada", () => {
    const casos: Array<[string, string | undefined]> = [
      ["sem cabeçalho Authorization", undefined],
      ["cabeçalho vazio", ""],
      ["só a palavra Bearer", "Bearer"],
      ["Bearer com espaço e nada", "Bearer "],
      ["esquema Basic", "Basic dGVzdGU6c2VuaGE="],
      ["token sem esquema", "TOKEN_PLACEHOLDER"],
      ["texto aleatório", "Bearer nao.e.um-token"],
      ["duas partes só", "Bearer abc.def"],
      ["dois tokens", "Bearer TOKEN_PLACEHOLDER TOKEN_PLACEHOLDER"],
    ];
    for (const [nome, cabecalho] of casos) {
      it(`responde 401 para ${nome}`, async () => {
        const valor = cabecalho?.replaceAll("TOKEN_PLACEHOLDER", tokenValido);
        assertSessaoInvalida(await consultarConta(app, valor), nome);
      });
    }

    it("não aceita o token na URL", async () => {
      for (const parametro of ["token", "access_token", "accessToken", "authorization"]) {
        const r = await app.inject({ method: "GET", url: `/auth/me?${parametro}=${tokenValido}` });
        assertSessaoInvalida(r, parametro);
      }
    });

    it("não aceita o token em cookie", async () => {
      const r = await app.inject({ method: "GET", url: "/auth/me", cookies: { token: tokenValido } });
      assertSessaoInvalida(r, "cookie");
    });
  });

  describe("token adulterado ou com algoritmo errado", () => {
    it("rejeita assinatura feita com outra chave", async () => {
      const token = montarToken(claimsValidas(), { chave: Buffer.alloc(32, 9) });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "outra chave");
    });

    it("rejeita conteúdo alterado depois de assinado", async () => {
      const [cabecalho, , assinatura] = tokenValido.split(".");
      const outroConteudo = Buffer.from(JSON.stringify({ ...claimsValidas(), sub: randomUUID() })).toString("base64url");
      assertSessaoInvalida(
        await consultarConta(app, `Bearer ${cabecalho}.${outroConteudo}.${assinatura}`),
        "conteúdo alterado",
      );
    });

    it("rejeita assinatura cortada", async () => {
      assertSessaoInvalida(await consultarConta(app, `Bearer ${tokenValido.slice(0, -3)}`), "cortada");
    });

    const algoritmos: Array<[string, Record<string, unknown>, "sha256" | "sha384" | "sha512" | null]> = [
      ["alg none sem assinatura", { alg: "none", typ: "JWT" }, null],
      ["alg None", { alg: "None", typ: "JWT" }, null],
      ["HS384", { alg: "HS384", typ: "JWT" }, "sha384"],
      ["HS512", { alg: "HS512", typ: "JWT" }, "sha512"],
      ["RS256 assinado como HMAC", { alg: "RS256", typ: "JWT" }, "sha256"],
      ["cabeçalho sem alg", { typ: "JWT" }, "sha256"],
    ];
    for (const [nome, cabecalho, hmac] of algoritmos) {
      it(`rejeita algoritmo fora da lista: ${nome}`, async () => {
        const token = montarToken(claimsValidas(), { cabecalho, hmac });
        assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), nome);
      });
    }
  });

  describe("claims", () => {
    it("rejeita token vencido (sem esperar 15 minutos)", async () => {
      const iat = agoraEmSegundos() - 901;
      const token = montarToken({ ...claimsValidas(), iat, exp: iat + 900 });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "vencido");
    });

    it("rejeita token que venceu há 1 segundo", async () => {
      const exp = agoraEmSegundos() - 1;
      const token = montarToken({ ...claimsValidas(), iat: exp - 900, exp });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "venceu agora");
    });

    it("tolera até 5 segundos de recuo do relógio só na emissão", async (t) => {
      const agora = agoraEmSegundos();
      t.mock.method(Date, "now", () => agora * 1000);
      for (const recuo of [1, 5, 6]) {
        const iat = agora + recuo;
        const token = montarToken({ ...claimsValidas(), iat, exp: iat + 900 });
        const resposta = await consultarConta(app, `Bearer ${token}`);
        assert.equal(resposta.statusCode, recuo <= 5 ? 200 : 401);
      }
    });

    it("rejeita token emitido no futuro", async () => {
      const iat = agoraEmSegundos() + 600;
      const token = montarToken({ ...claimsValidas(), iat, exp: iat + 900 });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "iat no futuro");
    });

    it("rejeita validade maior que 900 segundos", async () => {
      const iat = agoraEmSegundos();
      const token = montarToken({ ...claimsValidas(), iat, exp: iat + 3600 });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "validade longa");
    });

    it("rejeita validade menor que 900 segundos ou exp antes de iat", async () => {
      const iat = agoraEmSegundos();
      for (const exp of [iat + 60, iat - 10]) {
        const token = montarToken({ ...claimsValidas(), iat, exp });
        assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), `exp=${exp - iat}`);
      }
    });

    it("rejeita nbf no futuro", async () => {
      const token = montarToken({ ...claimsValidas(), nbf: agoraEmSegundos() + 300 });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "nbf");
    });

    for (const claim of ["sub", "iss", "aud", "iat", "exp"]) {
      it(`rejeita token sem a claim ${claim}`, async () => {
        const claims = claimsValidas();
        delete claims[claim];
        assertSessaoInvalida(await consultarConta(app, `Bearer ${montarToken(claims)}`), `sem ${claim}`);
      });
    }

    const valoresErrados: Array<[string, Record<string, unknown>]> = [
      ["emissor errado", { iss: "outro-servidor" }],
      ["destinatário errado", { aud: "outro-app" }],
      ["destinatário em lista com outro", { aud: ["outro-app"] }],
      ["sub que não é UUID", { sub: "teste_sessao" }],
      ["sub numérico", { sub: 1 }],
      ["iat em texto", { iat: String(agoraEmSegundos()) }],
      ["exp em texto", { exp: String(agoraEmSegundos() + 900) }],
    ];
    for (const [nome, alteracao] of valoresErrados) {
      it(`rejeita ${nome}`, async () => {
        const token = montarToken({ ...claimsValidas(), ...alteracao });
        assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), nome);
      });
    }

    it("rejeita conta inexistente (UUID válido, assinatura válida)", async () => {
      const token = montarToken({ ...claimsValidas(), sub: randomUUID() });
      assertSessaoInvalida(await consultarConta(app, `Bearer ${token}`), "conta inexistente");
    });

    it("rejeita o token de uma conta apagada do banco", async () => {
      const banco = new DatabaseSync(temporaria.caminhoBanco);
      banco.prepare("DELETE FROM users WHERE id = ?").run(conta.id);
      banco.close();
      assertSessaoInvalida(await consultarConta(app, `Bearer ${tokenValido}`), "conta apagada");
    });
  });

  describe("falhas internas", () => {
    it("responde 500, e não 401, se o banco falhar com um token válido", async () => {
      const banco = new DatabaseSync(temporaria.caminhoBanco);
      banco.exec("DROP TABLE users");
      banco.close();

      const erroOriginal = console.error;
      const registros: string[] = [];
      console.error = (...partes: unknown[]) => void registros.push(partes.join(" "));
      let r: LightMyRequestResponse;
      try {
        r = await consultarConta(app, `Bearer ${tokenValido}`);
      } finally {
        console.error = erroOriginal;
      }
      assert.equal(r.statusCode, 500, r.body);
      assert.deepEqual(r.json(), { erro: "Erro interno no servidor. Tente novamente mais tarde." });
      assert.ok(!(registros.join("\n") + r.body).includes(tokenValido), "o token não aparece nos registros");
      assert.ok(!(registros.join("\n") + r.body).includes(conta.id), "o id não aparece nos registros");
    });
  });
});

describe("chave da sessão por instância do servidor", () => {
  let temporaria: PastaTemporaria;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
  });

  afterEach(async () => {
    await temporaria.remover();
  });

  it("após reiniciar no mesmo banco, o token antigo vale 401 e um novo login funciona", async () => {
    // Sem chave injetada: cada instância gera a própria chave aleatória.
    const primeira = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    let tokenAntigo: string;
    try {
      assert.equal((await cadastrar(primeira, { username: "teste_reinicio", password: SENHA_FICTICIA })).statusCode, 201);
      const login = await entrar(primeira, { username: "teste_reinicio", password: SENHA_FICTICIA });
      tokenAntigo = (login.json() as { accessToken: string }).accessToken;
      assert.equal((await consultarConta(primeira, `Bearer ${tokenAntigo}`)).statusCode, 200);
    } finally {
      await primeira.close();
    }

    const segunda = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      assertSessaoInvalida(await consultarConta(segunda, `Bearer ${tokenAntigo}`), "token da instância anterior");
      const novoLogin = await entrar(segunda, { username: "teste_reinicio", password: SENHA_FICTICIA });
      assert.equal(novoLogin.statusCode, 200, "a conta continua existindo");
      const novoToken = (novoLogin.json() as { accessToken: string }).accessToken;
      assert.equal((await consultarConta(segunda, `Bearer ${novoToken}`)).statusCode, 200);
    } finally {
      await segunda.close();
    }
  });

  it("instâncias ao mesmo tempo usam chaves diferentes", async () => {
    const a = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    const b = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      await cadastrar(a, { username: "teste_chaves", password: SENHA_FICTICIA });
      const tokenA = ((await entrar(a, { username: "teste_chaves", password: SENHA_FICTICIA })).json() as {
        accessToken: string;
      }).accessToken;
      assert.equal((await consultarConta(a, `Bearer ${tokenA}`)).statusCode, 200);
      assert.equal((await consultarConta(b, `Bearer ${tokenA}`)).statusCode, 401);
    } finally {
      await a.close();
      await b.close();
    }
  });

  it("recusa chave injetada com menos de 32 bytes", async () => {
    await assert.rejects(
      construirApp({ caminhoBanco: temporaria.caminhoBanco, chaveJwt: Buffer.alloc(16, 1) }),
      /32 bytes/,
    );
  });

  it("a chave da instância não muda entre requisições", async () => {
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      await cadastrar(app, { username: "teste_fixa", password: SENHA_FICTICIA });
      const token = ((await entrar(app, { username: "teste_fixa", password: SENHA_FICTICIA })).json() as {
        accessToken: string;
      }).accessToken;
      for (let i = 0; i < 3; i++) {
        assert.equal((await consultarConta(app, `Bearer ${token}`)).statusCode, 200);
      }
    } finally {
      await app.close();
    }
  });
});

describe("compilado (dist)", () => {
  it("login e /auth/me funcionam pelo dist/app.js", async () => {
    const path = await import("node:path");
    const { fileURLToPath, pathToFileURL } = await import("node:url");
    const arquivo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "app.js");
    const modulo = (await import(pathToFileURL(arquivo).href)) as typeof import("../src/app.ts");
    const temporaria = await criarPastaTemporaria();
    const app = await modulo.construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      await cadastrar(app, { username: "teste_dist", password: SENHA_FICTICIA });
      const login = await entrar(app, { username: "teste_dist", password: SENHA_FICTICIA });
      assert.equal(login.statusCode, 200, login.body);
      const token = (login.json() as { accessToken: string }).accessToken;
      assert.equal((await consultarConta(app, `Bearer ${token}`)).statusCode, 200);
    } finally {
      await app.close();
      await temporaria.remover();
    }
  });
});
