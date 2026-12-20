import assert from "node:assert/strict";
import test from "node:test";
import { traduzirTexto } from "../src/traducaoDeTexto.ts";

test("texto exato, com espaços e quebras de linha soltos", () => {
  assert.equal(traduzirTexto("Enviar"), "Send");
  assert.equal(traduzirTexto("  Tentar\n   novamente "), "Try again");
});

test("modelo com pedaços que mudam, inclusive fora de ordem e traduzidos por dentro", () => {
  assert.equal(traduzirTexto("Mensagem para Amigos"), "Message to Amigos");
  assert.equal(traduzirTexto("Ver perfil de Ausente"), "View Ausente's profile");
  assert.equal(traduzirTexto("Mensagem para geral"), "Message to geral");
  assert.equal(traduzirTexto("Ver perfil de ana"), "View ana's profile");
  assert.equal(traduzirTexto("Muitas tentativas de entrar. Aguarde 1 minuto e tente de novo."), "Too many attempts to entrar. Wait 1 minute and try again.");
  assert.equal(traduzirTexto("Muitas tentativas. Aguarde 30 segundos."), "Too many attempts. Wait 30 seconds.");
});

test("o que não está na lista fica como está", () => {
  assert.equal(traduzirTexto("texto qualquer de uma pessoa"), null);
  assert.equal(traduzirTexto("   "), null);
});

test("modelos com {*} pegam qualquer nome; {} curto no começo só pega número", () => {
  assert.equal(traduzirTexto("Admin Teste, dono"), "Admin Teste, owner");
  assert.equal(traduzirTexto("ana colocou:"), "ana added:");
  assert.equal(traduzirTexto("3 pessoas"), "3 people");
  assert.equal(traduzirTexto("muitas pessoas"), null);
});
