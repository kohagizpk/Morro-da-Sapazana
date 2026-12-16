// Regressão da 1.1c.7: as regras de @sapazana/shared, vistas pelo desktop.
// A mesma tabela de casos existe em apps/server/test/regras-compartilhadas.test.ts,
// com os resultados esperados escritos à mão nos dois lados. Dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
import { cadastrarConta, consultarConta, entrarNaConta, type Opcoes } from "../src/api.ts";
import { FORMATO_USERNAME, validarNome, validarSenhaCadastro, validarSenhaLogin } from "../src/validacao.ts";

const KELVIN = "K"; // "K" (símbolo Kelvin): vira "k" em minúsculas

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

describe("regras compartilhadas no desktop: nome", () => {
  for (const [nome, problema, canonico] of CASOS_NOME) {
    it(`${JSON.stringify(nome)} → ${problema ?? "válido"}`, () => {
      assert.equal(problemaNoNome(nome), problema);
      assert.equal(nomeCanonico(nome), canonico);
      // O formulário mostra erro exatamente quando a regra recusa.
      assert.equal(validarNome(nome) === null, problema === null);
    });
  }

  it("o formato de entrada aceita maiúsculas, mas recusa o símbolo Kelvin", () => {
    assert.ok(FORMATO_USERNAME.test("KAI"));
    assert.ok(!FORMATO_USERNAME.test(`${KELVIN}ai`));
  });

  it("o nome canônico só tem minúsculas, números e _ (3 a 32)", () => {
    for (const valido of ["kai", "kai_01", "a".repeat(32)]) assert.ok(FORMATO_USERNAME_CANONICO.test(valido), valido);
    for (const invalido of ["Kai", "ka", "a".repeat(33), "kái", "kai-01", "@kai", `${KELVIN}ai`]) {
      assert.ok(!FORMATO_USERNAME_CANONICO.test(invalido), invalido);
    }
  });
});

describe("regras compartilhadas no desktop: senha", () => {
  assert.equal(SENHA_MINIMO, 15);
  assert.equal(SENHA_MAXIMO, 128);

  for (const [descricao, senha, problema, tamanho] of CASOS_SENHA) {
    it(`${descricao} → ${problema ?? "válida"} no cadastro`, () => {
      assert.equal(problemaNaSenhaDeCadastro(senha), problema);
      assert.equal(tamanhoDaSenha(senha), tamanho);
      assert.equal(textoBemFormado(senha), problema !== "malformada");
      assert.equal(validarSenhaCadastro(senha) === null, problema === null);
      // O login só exige a senha preenchida, mesmo curta ou quebrada.
      assert.equal(validarSenhaLogin(senha), null);
    });
  }

  it("as mensagens do formulário continuam as mesmas", () => {
    assert.equal(validarSenhaCadastro(""), "Crie uma senha.");
    assert.equal(validarSenhaCadastro(EMOJI.repeat(14)), "A senha deve ter de 15 a 128 caracteres. Agora tem 14.");
    assert.equal(validarSenhaCadastro(`${"a".repeat(15)}\uD83D`), "A senha contém caracteres inválidos.");
    assert.equal(validarSenhaLogin(""), "Digite a sua senha.");
    assert.equal(validarNome(""), "Digite o seu nome de usuário.");
    assert.equal(validarNome("@kai"), "Digite o nome sem o @ no começo.");
    assert.equal(validarNome("kái"), "Use apenas letras sem acento, números e _ (sublinhado).");
    assert.equal(validarNome("ab"), "O nome de usuário deve ter de 3 a 32 caracteres.");
  });
});

describe("regras compartilhadas no desktop: UUID", () => {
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

// fetch falso: devolve sempre a mesma resposta e guarda o corpo enviado.
function falso(status: number, corpo: unknown) {
  const enviados: (string | undefined)[] = [];
  const buscar = (async (_url: string, init: RequestInit) => {
    enviados.push(init.body as string | undefined);
    return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { enviados, opcoes: { buscar } satisfies Opcoes };
}

const ID = "0b8c1f7e-1111-4222-8333-944455556666";
const CRIADA = "2026-12-16T00:00:00.000Z";

describe("regras compartilhadas no desktop: cliente da API", () => {
  it("envia o nome com a caixa digitada (o servidor é quem converte)", async () => {
    const { enviados, opcoes } = falso(201, { user: { id: ID, username: "kai", createdAt: CRIADA } });
    assert.deepEqual(await cadastrarConta({ username: "KAI", password: EMOJI.repeat(15) }, opcoes), {
      ok: true,
      username: "kai",
    });
    assert.equal(enviados[0], JSON.stringify({ username: "KAI", password: EMOJI.repeat(15) }));
  });

  for (const username of ["Kai", "ka", "a".repeat(33), "kái", "kai-01", `${KELVIN}ai`]) {
    it(`recusa nome canônico inválido na resposta: ${JSON.stringify(username)}`, async () => {
      const usuario = { id: ID, username, createdAt: CRIADA };
      const esperado = { ok: false, falha: { tipo: "resposta-inesperada" } };
      assert.deepEqual(await cadastrarConta({ username: "kai", password: "x" }, falso(201, { user: usuario }).opcoes), esperado);
      assert.deepEqual(await consultarConta("a.b.c", falso(200, { user: usuario }).opcoes), esperado);
    });
  }

  it("recusa UUID inválido na resposta do login e do /auth/me", async () => {
    const usuario = { id: "0B8C1F7E-1111-4222-8333-944455556666", username: "kai", createdAt: CRIADA };
    const login = { accessToken: "a.b.c", tokenType: "Bearer", expiresIn: 900, user: usuario };
    const esperado = { ok: false, falha: { tipo: "resposta-inesperada" } };
    assert.deepEqual(await entrarNaConta({ username: "kai", password: "x" }, falso(200, login).opcoes), esperado);
    assert.deepEqual(await consultarConta("a.b.c", falso(200, { user: usuario }).opcoes), esperado);
  });
});
