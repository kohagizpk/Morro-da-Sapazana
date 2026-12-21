import assert from "node:assert/strict";
import { test } from "node:test";
import { InicioDepoisDoFim, recortarMono } from "../src/audioDeVideo.ts";

test("recorta no máximo 6,7 s, mistura os canais e converte para Int16", () => {
  const taxa = 100;
  const esquerdo = new Float32Array(2000).fill(1);
  const direito = new Float32Array(2000).fill(-1);
  const r = recortarMono([esquerdo, direito], taxa, 0);
  assert.equal(r.length, 670);
  assert.ok(r.every((v) => v === 0));
  const so = recortarMono([new Float32Array(5000).fill(1)], taxa, 15);
  assert.equal(so.length, 670);
  assert.equal(so[0], 0x7fff);
});

test("começo depois do fim do vídeo é recusado; recorte curto vai até o fim", () => {
  const c = [new Float32Array(300)];
  assert.throws(() => recortarMono(c, 100, 3), InicioDepoisDoFim);
  assert.equal(recortarMono(c, 100, 2).length, 100);
});
