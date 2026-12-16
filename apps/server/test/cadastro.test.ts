import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import {
  cadastrar,
  criarPastaTemporaria,
  lerUsuariosDoBanco,
  SENHA_FICTICIA,
  type PastaTemporaria,
} from "./ajudantes.ts";

// Limite alto para que o limitador de tentativas não atrapalhe os outros testes.
// O limitador tem testes próprios mais abaixo.
const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function assertSemSegredos(resposta: LightMyRequestResponse, senha: string): void {
  const texto = resposta.body;
  assert.ok(!texto.includes(senha), "a resposta não pode conter a senha");
  assert.ok(!texto.includes("$argon2"), "a resposta não pode conter o hash");
  assert.ok(!/hash/i.test(texto), "a resposta não pode citar hash (passwordHash ou password_hash)");
}

function assertErroSimples(resposta: LightMyRequestResponse, status: number): void {
  assert.equal(resposta.statusCode, status, resposta.body);
  const corpo = resposta.json() as { erro?: unknown };
  assert.deepEqual(Object.keys(corpo), ["erro"]);
  assert.equal(typeof corpo.erro, "string");
  assert.ok((corpo.erro as string).length > 0);
}

describe("POST /auth/register", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      limiteCadastro: LIMITE_FOLGADO,
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  describe("sucesso", () => {
    it("responde 201 somente com id, username e createdAt", async () => {
      const antes = Date.now();
      const resposta = await cadastrar(app, { username: "teste_01", password: SENHA_FICTICIA });
      const depois = Date.now();

      assert.equal(resposta.statusCode, 201, resposta.body);
      assert.match(String(resposta.headers["content-type"]), /^application\/json/);

      const corpo = resposta.json() as { user: { id: string; username: string; createdAt: string } };
      assert.deepEqual(Object.keys(corpo), ["user"]);
      assert.deepEqual(Object.keys(corpo.user).sort(), ["createdAt", "id", "username"]);
      assert.match(corpo.user.id, FORMATO_UUID);
      assert.equal(corpo.user.username, "teste_01");

      // Data em UTC no formato ISO 8601, terminando em Z.
      assert.match(corpo.user.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const criadoEm = Date.parse(corpo.user.createdAt);
      assert.ok(criadoEm >= antes - 1000 && criadoEm <= depois + 1000);

      assertSemSegredos(resposta, SENHA_FICTICIA);
    });

    it("grava o usuário no banco com o mesmo id e data da resposta", async () => {
      const resposta = await cadastrar(app, { username: "teste_02", password: SENHA_FICTICIA });
      const { user } = resposta.json() as { user: { id: string; createdAt: string } };

      const linhas = lerUsuariosDoBanco(temporaria.caminhoBanco);
      assert.equal(linhas.length, 1);
      assert.equal(linhas[0]?.id, user.id);
      assert.equal(linhas[0]?.username, "teste_02");
      assert.equal(linhas[0]?.created_at, user.createdAt);
      assert.notEqual(linhas[0]?.password_hash, SENHA_FICTICIA);
    });

    it("remove espaços externos do nome e grava em minúsculas", async () => {
      const resposta = await cadastrar(app, {
        username: "  Teste_MAIUSCULO \t",
        password: SENHA_FICTICIA,
      });
      assert.equal(resposta.statusCode, 201, resposta.body);
      assert.equal((resposta.json() as { user: { username: string } }).user.username, "teste_maiusculo");
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco)[0]?.username, "teste_maiusculo");
    });

    it("aceita nomes com 3 e com 32 caracteres", async () => {
      assert.equal((await cadastrar(app, { username: "abc", password: SENHA_FICTICIA })).statusCode, 201);
      const nome32 = "a".repeat(30) + "_9";
      assert.equal((await cadastrar(app, { username: nome32, password: SENHA_FICTICIA })).statusCode, 201);
    });

    it("aceita senhas com exatamente 15 e 128 caracteres", async () => {
      const senha15 = "x".repeat(15);
      const senha128 = "y".repeat(128);
      assert.equal((await cadastrar(app, { username: "senha_15", password: senha15 })).statusCode, 201);
      assert.equal((await cadastrar(app, { username: "senha_128", password: senha128 })).statusCode, 201);
    });

    it("conta caracteres Unicode, não bytes (128 emojis passam)", async () => {
      const senhaEmoji = "🐸".repeat(128); // 128 caracteres, 512 bytes em UTF-8
      const resposta = await cadastrar(app, { username: "teste_emoji", password: senhaEmoji });
      assert.equal(resposta.statusCode, 201, resposta.body);
      assertSemSegredos(resposta, senhaEmoji);
    });

    it("cria ids diferentes para usuários diferentes", async () => {
      const a = await cadastrar(app, { username: "teste_a", password: SENHA_FICTICIA });
      const b = await cadastrar(app, { username: "teste_b", password: SENHA_FICTICIA });
      const idA = (a.json() as { user: { id: string } }).user.id;
      const idB = (b.json() as { user: { id: string } }).user.id;
      assert.notEqual(idA, idB);
    });
  });

  describe("nomes duplicados", () => {
    it("responde 409 com mensagem genérica para nome repetido", async () => {
      const primeira = await cadastrar(app, { username: "teste_dup", password: SENHA_FICTICIA });
      assert.equal(primeira.statusCode, 201);

      const segunda = await cadastrar(app, { username: "teste_dup", password: "Outra senha ficticia 456" });
      assertErroSimples(segunda, 409);
      assert.match((segunda.json() as { erro: string }).erro, /indispon[ií]vel/i);
      assertSemSegredos(segunda, "Outra senha ficticia 456");
      assert.ok(!segunda.body.includes("teste_dup"), "a mensagem não deve repetir o nome");
      assert.ok(!/unique|constraint|sqlite/i.test(segunda.body), "sem detalhes internos do banco");
    });

    it("trata variações de maiúsculas e espaços como o mesmo nome", async () => {
      assert.equal((await cadastrar(app, { username: "teste_caixa", password: SENHA_FICTICIA })).statusCode, 201);
      assertErroSimples(await cadastrar(app, { username: "TESTE_Caixa", password: SENHA_FICTICIA }), 409);
      assertErroSimples(await cadastrar(app, { username: " teste_caixa ", password: SENHA_FICTICIA }), 409);
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 1);
    });

    it("aceita só um cadastro quando várias requisições chegam ao mesmo tempo", async () => {
      const variacoes = ["teste_simul", "TESTE_SIMUL", "Teste_Simul", " teste_simul", "teste_SIMUL", "tEsTe_sImUl"];
      const respostas = await Promise.all(
        variacoes.map((username) => cadastrar(app, { username, password: SENHA_FICTICIA })),
      );
      const codigos = respostas.map((r) => r.statusCode).sort();
      assert.deepEqual(codigos, [201, 409, 409, 409, 409, 409]);
      for (const r of respostas.filter((r) => r.statusCode === 409)) {
        assertErroSimples(r, 409);
      }
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 1);
    });
  });

  describe("entradas inválidas", () => {
    const casosInvalidos: Array<[string, unknown]> = [
      ["sem username", { password: SENHA_FICTICIA }],
      ["sem password", { username: "teste_x" }],
      ["objeto vazio", {}],
      ["username numérico", { username: 12345, password: SENHA_FICTICIA }],
      ["password numérico", { username: "teste_x", password: 123456789012345678 }],
      ["username nulo", { username: null, password: SENHA_FICTICIA }],
      ["password como lista", { username: "teste_x", password: [SENHA_FICTICIA] }],
      ["username como objeto", { username: { nome: "teste_x" }, password: SENHA_FICTICIA }],
      ["propriedade extra", { username: "teste_x", password: SENHA_FICTICIA, admin: true }],
      ["corpo é uma lista", [{ username: "teste_x", password: SENHA_FICTICIA }]],
      ["nome curto (2)", { username: "ab", password: SENHA_FICTICIA }],
      ["nome longo (33)", { username: "a".repeat(33), password: SENHA_FICTICIA }],
      ["nome só com espaços", { username: "     ", password: SENHA_FICTICIA }],
      ["nome com espaço interno", { username: "teste x", password: SENHA_FICTICIA }],
      ["nome com hífen", { username: "teste-x", password: SENHA_FICTICIA }],
      ["nome com acento", { username: "jose_ção", password: SENHA_FICTICIA }],
      ["nome com letra não ASCII parecida", { username: "tеste", password: SENHA_FICTICIA }],
      ["nome curto após remover espaços", { username: "  ab  ", password: SENHA_FICTICIA }],
      ["senha curta", { username: "teste_x", password: "curta" }],
      ["senha com 14 caracteres", { username: "teste_x", password: "x".repeat(14) }],
      ["senha com 129 caracteres", { username: "teste_x", password: "x".repeat(129) }],
      ["senha com 129 emojis", { username: "teste_x", password: "🐸".repeat(129) }],
      ["senha vazia", { username: "teste_x", password: "" }],
      ["senha com caractere Unicode quebrado", { username: "teste_x", password: "senha ficticia \ud800 quebrada" }],
    ];

    for (const [nome, corpo] of casosInvalidos) {
      it(`responde 400 para ${nome}`, async () => {
        const resposta = await cadastrar(app, corpo);
        assertErroSimples(resposta, 400);
        assertSemSegredos(resposta, SENHA_FICTICIA);
      });
    }

    it("responde 400 para o símbolo Kelvin (U+212A), que vira \"k\" em minúsculas", async () => {
      // Regressão: "\u212Aai".toLowerCase() === "kai". A regra ASCII deve valer
      // para o nome como foi enviado, antes de converter para minúsculas.
      const resposta = await cadastrar(app, { username: "\u212Aai", password: SENHA_FICTICIA });
      assertErroSimples(resposta, 400);
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 0, "não pode criar conta");
    });

    it("não grava nada no banco quando os dados são inválidos", async () => {
      for (const [, corpo] of casosInvalidos) {
        await cadastrar(app, corpo);
      }
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 0);
    });

    it("explica em português simples o problema da senha", async () => {
      const resposta = await cadastrar(app, { username: "teste_x", password: "curta" });
      assert.match((resposta.json() as { erro: string }).erro, /senha.*15.*128/i);
    });

    it("explica em português simples o problema do nome", async () => {
      const resposta = await cadastrar(app, { username: "a", password: SENHA_FICTICIA });
      assert.match((resposta.json() as { erro: string }).erro, /nome de usu[aá]rio.*3.*32/i);
    });

    it("responde 400 para JSON malformado", async () => {
      const resposta = await app.inject({
        method: "POST",
        url: "/auth/register",
        headers: { "content-type": "application/json" },
        payload: '{"username":"teste_x","password":',
      });
      assertErroSimples(resposta, 400);
    });

    it("responde 400 para JSON vazio", async () => {
      const resposta = await app.inject({
        method: "POST",
        url: "/auth/register",
        headers: { "content-type": "application/json" },
        payload: "",
      });
      assertErroSimples(resposta, 400);
    });

    it("responde 400 para tentativa de __proto__ no JSON", async () => {
      const resposta = await app.inject({
        method: "POST",
        url: "/auth/register",
        headers: { "content-type": "application/json" },
        payload: `{"username":"teste_x","password":"${SENHA_FICTICIA}","__proto__":{"admin":true}}`,
      });
      assertErroSimples(resposta, 400);
    });

    it("responde 415 quando o corpo não é JSON", async () => {
      const resposta = await app.inject({
        method: "POST",
        url: "/auth/register",
        headers: { "content-type": "text/plain" },
        payload: `username=teste_x&password=${SENHA_FICTICIA}`,
      });
      assertErroSimples(resposta, 415);
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 0);
    });

    it("responde 415 para formulário (x-www-form-urlencoded)", async () => {
      const resposta = await app.inject({
        method: "POST",
        url: "/auth/register",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        payload: "username=teste_x&password=senha",
      });
      assertErroSimples(resposta, 415);
    });

    it("rejeita sem cadastrar quando não há corpo", async () => {
      const resposta = await app.inject({ method: "POST", url: "/auth/register" });
      assertErroSimples(resposta, 400);
    });
  });

  describe("limite de tamanho do corpo", () => {
    it("responde 413 quando o corpo é grande demais", async () => {
      const resposta = await cadastrar(app, { username: "teste_x", password: "x".repeat(20_000) });
      assertErroSimples(resposta, 413);
      assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 0);
    });

    it("aceita o maior corpo válido (128 emojis escritos como \\u no JSON)", async () => {
      // Cada emoji vira 12 caracteres no JSON ("🐸"), o pior caso realista.
      const senhaEscapada = "\\ud83d\\udc38".repeat(128);
      const resposta = await app.inject({
        method: "POST",
        url: "/auth/register",
        headers: { "content-type": "application/json" },
        payload: `{"username":"${"b".repeat(32)}","password":"${senhaEscapada}"}`,
      });
      assert.equal(resposta.statusCode, 201, resposta.body);
    });
  });

  describe("senha preservada exatamente como recebida", () => {
    it("aceita senha com espaços nas pontas sem removê-los", async () => {
      const senha = "  Exemplo ficticio 123  ";
      const resposta = await cadastrar(app, { username: "teste_espaco", password: senha });
      assert.equal(resposta.statusCode, 201, resposta.body);
      assertSemSegredos(resposta, senha);
    });

    it("não completa com espaços uma senha curta", async () => {
      // 13 caracteres visíveis + 2 espaços = 15: deve passar, porque espaços contam.
      const resposta = await cadastrar(app, { username: "teste_esp15", password: " abcdefghijklm " });
      assert.equal(resposta.statusCode, 201, resposta.body);
      // 13 caracteres sem os espaços: deve falhar.
      assertErroSimples(await cadastrar(app, { username: "teste_esp13", password: "abcdefghijklm" }), 400);
    });

    it("aceita senha só de espaços com 15 caracteres (a política inicial só olha o tamanho)", async () => {
      const resposta = await cadastrar(app, { username: "teste_branco", password: " ".repeat(15) });
      assert.equal(resposta.statusCode, 201, resposta.body);
    });
  });
});

describe("limite de tentativas de cadastro (429)", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      limiteCadastro: { maximo: 3, janelaMs: 60_000 },
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("bloqueia com 429 depois do limite e informa quanto esperar", async () => {
    for (let i = 1; i <= 3; i++) {
      const r = await cadastrar(app, { username: `teste_lim${i}`, password: SENHA_FICTICIA });
      assert.equal(r.statusCode, 201, r.body);
    }
    const bloqueada = await cadastrar(app, { username: "teste_lim4", password: SENHA_FICTICIA });
    assertErroSimples(bloqueada, 429);
    assert.ok(Number(bloqueada.headers["retry-after"]) > 0, "deve haver o cabeçalho retry-after");
    assert.match((bloqueada.json() as { erro: string }).erro, /\d+ segundos/);
    assertSemSegredos(bloqueada, SENHA_FICTICIA);
    assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 3, "a 4ª tentativa não pode gravar");
  });

  it("conta também as tentativas inválidas", async () => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await cadastrar(app, { username: "x", password: "curta" })).statusCode, 400);
    }
    assertErroSimples(await cadastrar(app, { username: "teste_ok", password: SENHA_FICTICIA }), 429);
    assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 0);
  });

  it("bloqueia antes de ler o corpo (corpo enorme também recebe 429)", async () => {
    for (let i = 0; i < 3; i++) {
      await cadastrar(app, { username: "x", password: "curta" });
    }
    const resposta = await cadastrar(app, { username: "teste_x", password: "x".repeat(20_000) });
    assertErroSimples(resposta, 429);
  });

  it("conta separadamente cada endereço IP", async () => {
    for (let i = 0; i < 3; i++) {
      await cadastrar(app, { username: "x", password: "curta" }, { remoteAddress: "10.0.0.1" });
    }
    assert.equal(
      (await cadastrar(app, { username: "x", password: "curta" }, { remoteAddress: "10.0.0.1" })).statusCode,
      429,
    );
    const outroIp = await cadastrar(
      app,
      { username: "teste_outro_ip", password: SENHA_FICTICIA },
      { remoteAddress: "10.0.0.2" },
    );
    assert.equal(outroIp.statusCode, 201, outroIp.body);
  });

  it("não limita a rota /health", async () => {
    for (let i = 0; i < 10; i++) {
      assert.equal((await app.inject({ method: "GET", url: "/health" })).statusCode, 200);
    }
  });
});

describe("limite padrão de tentativas", () => {
  it("vem ligado mesmo sem configuração explícita", async () => {
    const temporaria = await criarPastaTemporaria();
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      let ultimo = 0;
      for (let i = 0; i < 50 && ultimo !== 429; i++) {
        ultimo = (await cadastrar(app, { username: "x", password: "curta" })).statusCode;
      }
      assert.equal(ultimo, 429);
    } finally {
      await app.close();
      await temporaria.remover();
    }
  });
});
