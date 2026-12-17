import assert from "node:assert/strict";
import { test } from "node:test";
import { excluirConta } from "../src/api.ts";

test("exclusão usa POST autenticado sem dados na URL e não segue redirecionamento", async () => {
  const senha = " senha fictícia 🐾 ";
  for (const [status, tipo] of [[204, null], [401, "sessao-invalida"], [403, "credenciais"], [409, "propriedade"], [429, "limite"], [200, "resposta-inesperada"]] as const) {
    let pedidos = 0;
    const resposta = await excluirConta("teste", senha, { buscar: async (url, opcoes) => {
      pedidos++;
      assert.equal(String(url), "http://127.0.0.1:3000/auth/me/delete");
      assert.equal(opcoes?.method, "POST");
      assert.equal(opcoes.redirect, "error");
      assert.equal(opcoes.cache, "no-store");
      assert.equal(opcoes.credentials, "omit");
      assert.equal(new Headers(opcoes.headers).get("authorization"), "Bearer teste");
      assert.deepEqual(JSON.parse(String(opcoes.body)), { password: senha, confirmation: "EXCLUIR" });
      return new Response(null, { status });
    } });
    assert.equal(pedidos, 1);
    assert.equal(resposta.ok ? null : resposta.falha.tipo, tipo);
  }
});
