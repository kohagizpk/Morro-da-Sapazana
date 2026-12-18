import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lerPreferencias } from "../src/preferenciasChamada.ts";

function comGuardado(valor: unknown) {
  const guardado = new Map([["sapazana.chamada", JSON.stringify(valor)]]);
  (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => guardado.get(k) ?? null } };
  return lerPreferencias();
}

describe("2.2c · nível de ruído guardado", () => {
  it("lê os níveis novos e converte o ligado/desligado das versões antigas", () => {
    assert.equal(comGuardado({ ruido: "alta" }).ruido, "alta");
    assert.equal(comGuardado({ ruido: false }).ruido, "desligada");
    assert.equal(comGuardado({ ruido: true }).ruido, "baixa");
    assert.equal(comGuardado({ ruido: "maxima" }).ruido, "baixa");
    assert.equal(comGuardado(null).ruido, "baixa");
  });
});
