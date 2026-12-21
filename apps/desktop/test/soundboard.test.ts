// Soundboard no app: cache em memória, volume próprio, ensurdecido e fila de toques.
// Portas simuladas: nada de rede nem de áudio de verdade.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SomDoServidor } from "@sapazana/shared";
import { Soundboard, SONS_GUARDADOS, TOQUES_AO_MESMO_TEMPO, type PortaSoundboard, type Tocando } from "../src/soundboard.ts";

const S = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const som = (n: number): SomDoServidor => ({ id: id(n), name: `Som ${n}`, emoji: n === 1 ? "🔔" : null, type: "audio/ogg", size: 10, durationMs: 1000, createdBy: id(99), createdAt: "2026-01-01T00:00:00.000Z" });

function criar(quantos = 30, volume = 1) {
  const chamadas = { listar: 0, baixar: [] as string[], toques: [] as { volume: number; parado: boolean; fim: () => void }[] };
  const porta: PortaSoundboard = {
    listar: async () => {
      chamadas.listar++;
      return Array.from({ length: quantos }, (_, i) => som(i + 1));
    },
    baixar: async (_s, soundId) => {
      chamadas.baixar.push(soundId);
      return new Blob(["x"]);
    },
    tocar: (_arquivo, vol, _saida, aoFim) => {
      const toque = { volume: vol, parado: false, fim: aoFim };
      chamadas.toques.push(toque);
      const t: Tocando = { parar: () => { toque.parado = true; aoFim(); } };
      return t;
    },
  };
  return { sb: new Soundboard(porta, volume), chamadas };
}

describe("soundboard", () => {
  it("toca com o volume próprio, avisa quem tocou e lê o catálogo uma vez só", async () => {
    const { sb, chamadas } = criar(30, 0.4);
    const aviso = await sb.receber(S, id(1), "ana", false);
    assert.equal(aviso?.nome, "Som 1");
    assert.equal(aviso?.emoji, "🔔");
    assert.equal(aviso?.de, "ana");
    assert.equal(chamadas.toques[0].volume, 0.4);
    await sb.receber(S, id(2), "bia", false);
    assert.equal(chamadas.listar, 1);
    // Som que o servidor não lista mais: nada toca.
    assert.equal(await sb.receber(S, id(500), "ana", false), null);
    assert.equal(chamadas.toques.length, 2);
  });

  it("ensurdecido e volume zero não baixam nem tocam", async () => {
    const { sb, chamadas } = criar();
    assert.equal(await sb.receber(S, id(1), "ana", true), null);
    sb.definirVolume(0);
    assert.equal(await sb.receber(S, id(1), "ana", false), null);
    assert.equal(chamadas.baixar.length, 0);
    assert.equal(chamadas.toques.length, 0);
    sb.definirVolume(7); // acima de 100%: trava em 1
    assert.equal(sb.volume, 1);
    sb.definirVolume(Number.NaN);
    assert.equal(sb.volume, 1);
    assert.ok(await sb.receber(S, id(1), "ana", false));
  });

  it("silenciar (volume zero) para o que está tocando", async () => {
    const { sb, chamadas } = criar();
    await sb.receber(S, id(1), "ana", false);
    sb.definirVolume(0);
    assert.equal(chamadas.toques[0].parado, true);
    assert.equal(sb.tocandoAgora, 0);
  });

  it("baixa cada som uma vez, mesmo com pedidos ao mesmo tempo", async () => {
    const { sb, chamadas } = criar();
    await Promise.all([sb.receber(S, id(1), "ana", false), sb.receber(S, id(1), "bia", false)]);
    await sb.receber(S, id(1), "caio", false);
    assert.deepEqual(chamadas.baixar, [id(1)]);
  });

  it("no máximo dois ao mesmo tempo: o mais antigo para", async () => {
    const { sb, chamadas } = criar();
    for (const n of [1, 2, 3]) await sb.receber(S, id(n), "ana", false);
    assert.equal(TOQUES_AO_MESMO_TEMPO, 2);
    assert.equal(chamadas.toques.length, 3);
    assert.deepEqual(chamadas.toques.map((t) => t.parado), [true, false, false]);
    assert.equal(sb.tocandoAgora, 2);
    chamadas.toques[2].fim(); // acabou sozinho
    assert.equal(sb.tocandoAgora, 1);
  });

  it("guarda poucos arquivos: o menos usado sai primeiro", async () => {
    const { sb, chamadas } = criar();
    for (let n = 1; n <= SONS_GUARDADOS + 1; n++) await sb.receber(S, id(n), "ana", false);
    chamadas.baixar.length = 0;
    await sb.receber(S, id(SONS_GUARDADOS + 1), "ana", false); // ainda guardado
    assert.deepEqual(chamadas.baixar, []);
    await sb.receber(S, id(1), "ana", false); // o primeiro já saiu
    assert.deepEqual(chamadas.baixar, [id(1)]);
  });

  it("limpar ao sair da chamada para tudo e solta os arquivos", async () => {
    const { sb, chamadas } = criar();
    await sb.receber(S, id(1), "ana", false);
    sb.limpar();
    assert.equal(chamadas.toques[0].parado, true);
    await sb.receber(S, id(1), "ana", false);
    assert.equal(chamadas.baixar.length, 2);
    assert.equal(chamadas.listar, 2);
  });
});
