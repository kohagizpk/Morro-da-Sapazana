import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atualizarFala, LIMIAR_DE_FALA, nivelDoSom, SEGURAR_FALA_MS } from "../src/falando.ts";

describe("quem está falando", () => {
  it("mede o volume: silêncio é 0 e onda cheia é 1", () => {
    assert.equal(nivelDoSom([]), 0);
    assert.equal(nivelDoSom([0, 0, 0, 0]), 0);
    assert.equal(nivelDoSom([1, -1, 1, -1]), 1);
  });

  it("só passa a falar acima do limiar", () => {
    assert.equal(atualizarFala(LIMIAR_DE_FALA / 2, 1000, null).falando, false);
    assert.equal(atualizarFala(LIMIAR_DE_FALA, 1000, null).falando, true);
  });

  it("segura a borda por um instante depois da última fala e depois solta", () => {
    const fala = atualizarFala(0.5, 1000, null);
    assert.equal(atualizarFala(0, 1000 + SEGURAR_FALA_MS, fala.ultimaFala).falando, true);
    const parou = atualizarFala(0, 1000 + SEGURAR_FALA_MS + 1, fala.ultimaFala);
    assert.equal(parou.falando, false);
    assert.equal(parou.ultimaFala, 1000);
  });
});
