// Regressão da 1.1c.7: as regras de @sapazana/shared, vistas pelo servidor.
// A mesma tabela de casos existe em apps/desktop/test/regras-compartilhadas.test.ts,
// com os resultados esperados escritos à mão nos dois lados. Bancos
// temporários, Fastify inject e dados fictícios: nada é aberto na rede.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import argon2 from "argon2";
import type { FastifyInstance } from "fastify";
import {
  FORMATO_USERNAME_CANONICO,
  FORMATO_UUID,
  nomeCanonico,
  problemaNaSenhaDeCadastro,
  problemaNoNome,
  SENHA_MAXIMO,
  SENHA_MINIMO,
  tamanhoDaSenha,
  textoBemFormado,
} from "@sapazana/shared";
import { construirApp } from "../src/app.ts";
import { validarCadastro } from "../src/auth/cadastro.ts";
import {
  agoraEmSegundos,
  cadastrar,
  CHAVE_TESTE,
  consultarConta,
  criarPastaTemporaria,
  entrar,
  lerUsuariosDoBanco,
  montarToken,
  SENHA_FICTICIA,
  type PastaTemporaria,
} from "./ajudantes.ts";

const KELVIN = "K"; // "K" (símbolo Kelvin): vira "k" em minúsculas
const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_CREDENCIAIS = { erro: "Usuário ou senha inválidos." };
const ERRO_NOME = {
  erro: "O nome de usuário deve ter de 3 a 32 caracteres, usando só letras sem acento (a-z), números e sublinhado (_).",
};
const ERRO_TAMANHO_SENHA = { erro: "A senha deve ter de 15 a 128 caracteres." };
const ERRO_SENHA_QUEBRADA = { erro: "A senha contém caracteres inválidos." };

// [nome digitado, problema esperado, nome canônico esperado]
const CASOS_NOME: [string, string | null, string | null][] = [
  ["ab", "tamanho", null],
  ["abc", null, "abc"],
  ["a".repeat(32), null, "a".repeat(32)],
  ["a".repeat(33), "tamanho", null],
  ["Kai", null, "kai"],
  [" KAI ", null, "kai"],
  [`${KELVIN}ai`, "caracteres", null],
  [` ${KELVIN}AI `, "caracteres", null],
  ["@kai", "arroba", null],
  ["ka@i", "caracteres", null],
  ["kái", "caracteres", null],
  ["kai-01", "caracteres", null],
  ["kai 01", "caracteres", null],
  ["", "vazio", null],
  ["   ", "vazio", null],
  ["Kai_01", null, "kai_01"],
];

const EMOJI = "🐈";
// [descrição, senha, problema no cadastro, tamanho em pontos de código]
const CASOS_SENHA: [string, string, string | null, number][] = [
  ["14 emojis", EMOJI.repeat(14), "tamanho", 14],
  ["15 emojis", EMOJI.repeat(15), null, 15],
  ["128 emojis", EMOJI.repeat(128), null, 128],
  ["129 emojis", EMOJI.repeat(129), "tamanho", 129],
  ["14 espaços", " ".repeat(14), "tamanho", 14],
  ["15 espaços", " ".repeat(15), null, 15],
  ["espaços nas pontas contam", ` ${"a".repeat(13)} `, null, 15],
  ["metade alta de um emoji", `${"a".repeat(15)}\uD83D`, "malformada", 16],
  ["metade baixa de um emoji", `\uDC08${"a".repeat(15)}`, "malformada", 16],
  ["metades na ordem errada", `${"a".repeat(15)}\uDC08\uD83D`, "malformada", 17],
  ["senha curta", "abc", "tamanho", 3],
];

describe("regras compartilhadas no servidor: nome", () => {
  for (const [nome, problema, canonico] of CASOS_NOME) {
    it(`${JSON.stringify(nome)} → ${problema ?? "válido"}`, () => {
      assert.equal(problemaNoNome(nome), problema);
      assert.equal(nomeCanonico(nome), canonico);
      // O cadastro aceita exatamente os nomes válidos e grava o canônico.
      const resultado = validarCadastro({ username: nome, password: SENHA_FICTICIA.padEnd(15, "!") });
      assert.deepEqual(
        resultado,
        canonico === null
          ? { ok: false, mensagem: ERRO_NOME.erro }
          : { ok: true, username: canonico, password: SENHA_FICTICIA.padEnd(15, "!") },
      );
    });
  }

  it("o nome canônico só tem minúsculas, números e _ (3 a 32)", () => {
    for (const valido of ["kai", "kai_01", "a".repeat(32)]) assert.ok(FORMATO_USERNAME_CANONICO.test(valido), valido);
    for (const invalido of ["Kai", "ka", "a".repeat(33), "kái", "kai-01", "@kai", `${KELVIN}ai`]) {
      assert.ok(!FORMATO_USERNAME_CANONICO.test(invalido), invalido);
    }
  });
});

describe("regras compartilhadas no servidor: senha", () => {
  assert.equal(SENHA_MINIMO, 15);
  assert.equal(SENHA_MAXIMO, 128);

  for (const [descricao, senha, problema, tamanho] of CASOS_SENHA) {
    it(`${descricao} → ${problema ?? "válida"} no cadastro`, () => {
      assert.equal(problemaNaSenhaDeCadastro(senha), problema);
      assert.equal(tamanhoDaSenha(senha), tamanho);
      // A regra compartilhada é a mesma de String.prototype.isWellFormed.
      assert.equal(textoBemFormado(senha), senha.isWellFormed());
      const esperado =
        problema === null
          ? { ok: true, username: "kai", password: senha }
          : { ok: false, mensagem: (problema === "malformada" ? ERRO_SENHA_QUEBRADA : ERRO_TAMANHO_SENHA).erro };
      assert.deepEqual(validarCadastro({ username: "Kai", password: senha }), esperado);
    });
  }

  it("textoBemFormado concorda com isWellFormed em sequências de borda", () => {
    const pedacos = ["", "a", "\uD83D", "\uDC08", "🐈", "􏿿", "\uD800", "\uDFFF", "￿", "\u0000"];
    for (const a of pedacos) {
      for (const b of pedacos) {
        for (const c of pedacos) {
          const texto = a + b + c;
          assert.equal(textoBemFormado(texto), texto.isWellFormed(), JSON.stringify(texto));
        }
      }
    }
  });
});

describe("regras compartilhadas no servidor: UUID", () => {
  it("aceita o formato de randomUUID() e recusa variações", () => {
    assert.ok(FORMATO_UUID.test("0b8c1f7e-1111-4222-8333-944455556666"));
    for (const invalido of [
      "",
      "0B8C1F7E-1111-4222-8333-944455556666",
      "0b8c1f7e11114222833394445555666",
      "0b8c1f7e-1111-4222-8333-94445555666",
      "0b8c1f7e-1111-4222-8333-9444555566667",
      " 0b8c1f7e-1111-4222-8333-944455556666",
      "0b8c1f7e-1111-4222-8333-94445555666g",
    ]) {
      assert.ok(!FORMATO_UUID.test(invalido), JSON.stringify(invalido));
    }
  });
});

describe("regras compartilhadas no servidor: rotas", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("cadastro com \" KAI \" grava kai; login com KAI, \" kai \" e kai entra na mesma conta", async () => {
    const cadastro = await cadastrar(app, { username: " KAI ", password: SENHA_FICTICIA });
    assert.equal(cadastro.statusCode, 201);
    const conta = (cadastro.json() as { user: { id: string; username: string } }).user;
    assert.equal(conta.username, "kai");
    assert.ok(FORMATO_UUID.test(conta.id));
    assert.deepEqual(
      lerUsuariosDoBanco(temporaria.caminhoBanco).map((linha) => linha.username),
      ["kai"],
    );

    for (const nome of ["KAI", " kai ", "kai"]) {
      const login = await entrar(app, { username: nome, password: SENHA_FICTICIA });
      assert.equal(login.statusCode, 200, nome);
      const { accessToken, user } = login.json() as { accessToken: string; user: { id: string } };
      assert.equal(user.id, conta.id);
      const me = await consultarConta(app, `Bearer ${accessToken}`);
      assert.equal(me.statusCode, 200);
      assert.equal((me.json() as { user: { username: string } }).user.username, "kai");
    }
  });

  it("cadastro recusa Kai, @, acento, hífen e tamanhos 2 e 33 sem gravar nada", async () => {
    for (const nome of [`${KELVIN}ai`, "@kai", "kái", "kai-01", "ab", "a".repeat(33)]) {
      const resposta = await cadastrar(app, { username: nome, password: SENHA_FICTICIA });
      assert.equal(resposta.statusCode, 400, nome);
      assert.deepEqual(resposta.json(), ERRO_NOME);
    }
    assert.deepEqual(lerUsuariosDoBanco(temporaria.caminhoBanco), []);
  });

  it("login com nome em formato inválido: 401 genérico, ainda conferindo o hash fictício", async (t) => {
    await cadastrar(app, { username: "kai", password: SENHA_FICTICIA });
    const verificar = t.mock.method(argon2, "verify");
    for (const nome of [`${KELVIN}ai`, "@kai", "kái", "kai-01", "ab", "a".repeat(33)]) {
      const chamadasAntes = verificar.mock.callCount();
      const resposta = await entrar(app, { username: nome, password: SENHA_FICTICIA });
      assert.equal(resposta.statusCode, 401, nome);
      assert.deepEqual(resposta.json(), ERRO_CREDENCIAIS);
      assert.equal(verificar.mock.callCount(), chamadasAntes + 1, `${nome}: o hash fictício é conferido`);
    }
  });

  it("login com senha curta errada é 401 de credenciais, não erro de tamanho", async () => {
    await cadastrar(app, { username: "kai", password: SENHA_FICTICIA });
    const resposta = await entrar(app, { username: "kai", password: "abc" });
    assert.equal(resposta.statusCode, 401);
    assert.deepEqual(resposta.json(), ERRO_CREDENCIAIS);
  });

  it("login e cadastro recusam Unicode quebrado com 400", async () => {
    for (const rota of [cadastrar, entrar]) {
      const resposta = await rota(app, { username: "kai", password: `${"a".repeat(15)}\uD83D` });
      assert.equal(resposta.statusCode, 400);
      assert.deepEqual(resposta.json(), ERRO_SENHA_QUEBRADA);
    }
  });

  it("senhas de 15 e 128 emojis e de 15 espaços são aceitas; 14 e 129 não", async () => {
    const casos: [string, string, number][] = [
      ["conta_15e", EMOJI.repeat(15), 201],
      ["conta_128e", EMOJI.repeat(128), 201],
      ["conta_15s", " ".repeat(15), 201],
      ["conta_14e", EMOJI.repeat(14), 400],
      ["conta_129e", EMOJI.repeat(129), 400],
    ];
    for (const [nome, senha, status] of casos) {
      const cadastro = await cadastrar(app, { username: nome, password: senha });
      assert.equal(cadastro.statusCode, status, nome);
      if (status === 201) {
        assert.equal((await entrar(app, { username: nome, password: senha })).statusCode, 200, nome);
      }
    }
  });

  it("/auth/me recusa token com sub fora do formato UUID", async () => {
    const iat = agoraEmSegundos();
    const claims = { iss: "sapazana-server", aud: "sapazana-desktop", iat, exp: iat + 900 };
    for (const sub of ["0B8C1F7E-1111-4222-8333-944455556666", "kai", "0b8c1f7e-1111-4222-8333-94445555666"]) {
      const resposta = await consultarConta(app, `Bearer ${montarToken({ ...claims, sub })}`);
      assert.equal(resposta.statusCode, 401, sub);
    }
  });
});
