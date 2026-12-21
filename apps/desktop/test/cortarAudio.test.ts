import assert from "node:assert/strict";
import { test } from "node:test";
import { ajustarTrecho, picos, recortarMono, TRECHO_MAXIMO_S, TRECHO_MINIMO_S } from "../src/cortarAudio.ts";

test("trecho nunca passa de 6,7 s: o outro ponto acompanha", () => {
  assert.deepEqual(ajustarTrecho(30, 10, 25, "ini"), [10, 10 + TRECHO_MAXIMO_S]);
  const [i, f] = ajustarTrecho(30, 5, 25, "fim");
  assert.equal(f, 25);
  assert.ok(Math.abs(i - (25 - TRECHO_MAXIMO_S)) < 1e-9);
});

test("trecho nunca fica menor que 0,1 s nem sai do áudio", () => {
  const [a, b] = ajustarTrecho(10, 4, 4, "ini");
  assert.equal(a, 4);
  assert.ok(Math.abs(b - 4 - TRECHO_MINIMO_S) < 1e-9);
  const [i, f] = ajustarTrecho(10, 9.99, 10, "ini");
  assert.equal(f, 10);
  assert.ok(Math.abs(i - (10 - TRECHO_MINIMO_S)) < 1e-9);
  assert.deepEqual(ajustarTrecho(10, -3, 50, "fim"), [10 - TRECHO_MAXIMO_S, 10]);
});

test("recorta o trecho pedido, mistura os canais e converte para Int16", () => {
  const taxa = 100;
  const r = recortarMono([new Float32Array(2000).fill(1), new Float32Array(2000).fill(-1)], taxa, 1, 3);
  assert.equal(r.length, 200);
  assert.ok(r.every((v) => v === 0));
  const so = recortarMono([new Float32Array(5000).fill(1)], taxa, 15, 40);
  assert.equal(so.length, 670);
  assert.equal(so[0], 0x7fff);
  assert.equal(recortarMono([new Float32Array(300)], taxa, 5, 8).length, 0);
});

test("picos: uma altura por barra", () => {
  const p = picos(Float32Array.from([0, 0.5, -1, 0.25]), 2);
  assert.deepEqual(p, [0.5, 1]);
});
