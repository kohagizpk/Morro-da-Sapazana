// Blocos da ponte da Live (o som do aplicativo vindo do app Electron).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Contador, lerQuadro } from "../src/diagnostico/audioLive.ts";

function bloco(seq: number, ms: number, amostras: number[]): ArrayBuffer {
  const dados = new ArrayBuffer(16 + amostras.length * 4);
  const v = new DataView(dados);
  v.setBigUint64(0, BigInt(seq), true);
  v.setFloat64(8, ms, true);
  amostras.forEach((a, i) => { v.setFloat32(16 + i * 4, a, true); });
  return dados;
}

describe("blocos da ponte", () => {
  it("lê sequência, hora e amostras estéreo", () => {
    const q = lerQuadro(bloco(7, 1000.5, [0.25, -0.5]));
    assert.equal(q?.seq, 7);
    assert.equal(q?.ms, 1000.5);
    assert.deepEqual([...(q?.amostras ?? [])], [0.25, -0.5]);
  });

  it("recusa bloco curto, vazio, ímpar ou de outro tipo", () => {
    assert.equal(lerQuadro(new ArrayBuffer(16)), null);
    assert.equal(lerQuadro(new ArrayBuffer(20)), null, "só um canal");
    assert.equal(lerQuadro(new Uint8Array(24)), null);
    assert.equal(lerQuadro("x"), null);
  });

  it("conta perdidos pela sequência e calcula o atraso", () => {
    const c = new Contador();
    c.registrar(10, 1000, 1170);
    c.registrar(11, 1020, 1190);
    c.registrar(14, 1080, 1250);
    assert.equal(c.recebidos, 3);
    assert.equal(c.perdidos, 2);
    assert.equal(Math.round(c.atrasoMs), 170);
  });
});
