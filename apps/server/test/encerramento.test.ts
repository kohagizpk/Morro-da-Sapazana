// 1.2.5 · Encerramento único do servidor (sinais e falha ao abrir a porta).
// Usa um servidor falso: nada de porta, processo ou banco real.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { criarEncerramento } from "../src/encerramento.ts";

function servidorFalso(fechar: () => Promise<void> = async () => {}) {
  const estado = { fechamentos: 0, saidas: [] as number[] };
  const app = {
    close: async () => {
      estado.fechamentos += 1;
      await fechar();
    },
  };
  const encerrar = criarEncerramento(app, (codigo) => estado.saidas.push(codigo));
  return { estado, encerrar };
}

describe("encerramento do servidor", () => {
  it("encerramento normal fecha uma vez e sai com o código pedido", async (t) => {
    t.mock.method(console, "log", () => {});
    const { estado, encerrar } = servidorFalso();
    await encerrar(0);
    assert.deepEqual(estado, { fechamentos: 1, saidas: [0] });
  });

  it("um segundo pedido durante o fechamento não fecha de novo", async (t) => {
    const avisos = t.mock.method(console, "log", () => {});
    let liberar!: () => void;
    const { estado, encerrar } = servidorFalso(() => new Promise((r) => (liberar = r)));
    const primeiro = encerrar(0);
    const segundo = encerrar(0);
    const terceiro = encerrar(1);
    await new Promise((r) => setImmediate(r)); // o fechamento começa numa microtarefa
    liberar();
    await Promise.all([primeiro, segundo, terceiro]);
    assert.deepEqual(estado, { fechamentos: 1, saidas: [0] });
    assert.equal(avisos.mock.callCount(), 2);
  });

  it("falha ao fechar: avisa sem a mensagem interna e sai com 1", async (t) => {
    const erros = t.mock.method(console, "error", () => {});
    const { estado, encerrar } = servidorFalso(async () => {
      throw new Error("detalhe-interno-ficticio");
    });
    await encerrar(0);
    assert.deepEqual(estado, { fechamentos: 1, saidas: [1] });
    const texto = erros.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
    assert.match(texto, /Erro ao encerrar o servidor/);
    assert.doesNotMatch(texto, /detalhe-interno-ficticio/);
  });

  it("falha ao abrir a porta mantém o código 1 mesmo se o fechamento der certo", async () => {
    const { estado, encerrar } = servidorFalso();
    await encerrar(1);
    assert.deepEqual(estado, { fechamentos: 1, saidas: [1] });
  });
});
