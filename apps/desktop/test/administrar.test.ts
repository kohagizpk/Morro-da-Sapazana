// Sair, apagar e banir (caminhos da API) e o aviso do sistema. Nada de rede real.
import assert from "node:assert/strict";
import { test } from "node:test";
import { apagarCanal, apagarServidor, listarBanidos, mudarBanimento } from "../src/api.ts";
import { avisarNoSistema } from "../src/avisos.ts";

const S = "11111111-1111-4111-8111-111111111111";
const X = "22222222-2222-4222-8222-222222222222";

test("administração usa o método e o caminho certos e recusa id malformado sem pedir nada", async () => {
  const pedidos: string[] = [];
  const buscar = async (url: unknown, opcoes?: RequestInit) => {
    pedidos.push(`${opcoes?.method} ${new URL(String(url)).pathname}`);
    return opcoes?.method === "GET"
      ? new Response(JSON.stringify({ bans: [{ id: X, username: "nina", displayName: "Nina" }] }), { status: 200 })
      : new Response(null, { status: 204 });
  };
  const o = { buscar: buscar as typeof fetch };
  assert.ok((await apagarCanal("t", S, X, o)).ok);
  assert.ok((await apagarServidor("t", S, o)).ok);
  assert.ok((await mudarBanimento("t", S, X, true, o)).ok);
  assert.ok((await mudarBanimento("t", S, X, false, o)).ok);
  const lista = await listarBanidos("t", S, o);
  assert.ok(lista.ok && lista.pessoas[0]?.username === "nina");
  assert.ok(!(await apagarServidor("t", "../auth/me", o)).ok);
  assert.deepEqual(pedidos, [`DELETE /servers/${S}/channels/${X}`, `DELETE /servers/${S}`, `PUT /servers/${S}/bans/${X}`, `DELETE /servers/${S}/bans/${X}`, `GET /servers/${S}/bans`]);
});

test("o aviso do sistema só sai ligado, permitido e com a janela fora de foco", () => {
  const avisos: string[] = [];
  let foco = false;
  let ligado = true;
  class Falso {
    static permission = "granted";
    constructor(_titulo: string, opcoes: { body: string }) {
      avisos.push(opcoes.body);
    }
  }
  const g = globalThis as Record<string, unknown>;
  const antes = { Notification: g.Notification, document: g.document, window: g.window };
  Object.assign(g, { Notification: Falso, document: { hasFocus: () => foco }, window: { localStorage: { getItem: () => JSON.stringify({ avisos: ligado }) } } });
  try {
    avisarNoSistema("a", false, "Casa");
    avisarNoSistema("a", true, "Casa");
    avisarNoSistema("b", false, null);
    assert.deepEqual(avisos, ["Mensagem nova em Casa", "Marcaram você em Casa", "Mensagem privada nova"]);
    foco = true;
    avisarNoSistema("a", false, "Casa");
    foco = false;
    ligado = false;
    avisarNoSistema("a", false, "Casa");
    ligado = true;
    Falso.permission = "denied";
    avisarNoSistema("a", false, "Casa");
    assert.equal(avisos.length, 3);
  } finally {
    Object.assign(g, antes);
  }
});
