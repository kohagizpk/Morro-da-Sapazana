import assert from "node:assert/strict";
import { it } from "node:test";
import { validarNome, validarSenhaCadastro, validarSenhaLogin } from "../src/validacao.ts";

it("nome aceita ASCII e espaços externos, sem transformar K em k", () => {
  for (const nome of [" Kai ", "A_0", "a".repeat(32)]) assert.equal(validarNome(nome), null);
  for (const nome of ["", "ab", "a".repeat(33), "@kai", "Kai", "kái", "a b", "a-b"]) {
    assert.ok(validarNome(nome), nome);
  }
});

it("cadastro conta caracteres inteiros, incluindo emoji e espaços", () => {
  for (const simbolo of ["a", "🐈", " "]) {
    for (const tamanho of [7, 8, 14, 15, 128, 129]) {
      assert.equal(validarSenhaCadastro(simbolo.repeat(tamanho)) === null, tamanho >= 8 && tamanho <= 128);
    }
  }
  for (const invalido of ["\uD800", "\uDC00"]) {
    assert.ok(validarSenhaCadastro("a".repeat(15) + invalido));
  }
});

it("login exige preenchimento sem impor as regras do cadastro", () => {
  assert.ok(validarSenhaLogin(""));
  assert.equal(validarSenhaLogin(" "), null);
  assert.equal(validarSenhaLogin("abc"), null);
  assert.ok(validarSenhaCadastro("abc"));
});
