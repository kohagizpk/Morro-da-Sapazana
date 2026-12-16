import assert from "node:assert/strict";
import test from "node:test";
import { conectarPrevia } from "../src/diagnostico/previa.ts";

function simular(play: () => Promise<void>) {
  let quadro = () => {};
  const video = Object.assign(new EventTarget(), {
    videoWidth: 640, videoHeight: 480, paused: false, play,
    requestVideoFrameCallback(fn: () => void) { quadro = fn; return 1; },
    pause() { this.paused = true; },
  }) as unknown as HTMLVideoElement;
  const fluxo = { getVideoTracks: () => [{ muted: false }] } as unknown as MediaStream;
  const relatos: string[] = [];
  const falhas: number[] = [];
  const player = conectarPrevia(video, fluxo, texto => relatos.push(texto), codigo => falhas.push(codigo));
  return { video, player, relatos, quadro, falhas };
}

test("resolução sozinha não confirma quadro e fechar solta a prévia", (t) => {
  const { video, player, quadro, relatos } = simular(async () => {});
  t.after(() => player.fechar());
  assert.equal(video.muted, true);
  assert.equal(player.temQuadro(), false);
  quadro();
  assert.equal(player.temQuadro(), true);
  player.fechar();
  assert.equal(video.srcObject, null);
  assert.equal(video.paused, true);
  const total = relatos.length;
  quadro();
  assert.equal(relatos.length, total);
});

test("recusa de play permite nova tentativa sem pedir outra captura", async t => {
  let tentativas = 0;
  const { player, relatos } = simular(async () => {
    if (++tentativas === 1) throw new DOMException("privado", "NotAllowedError");
  });
  t.after(() => player.fechar());
  await Promise.resolve();
  assert.match(relatos.at(-1)!, /NotAllowedError/);
  assert.doesNotMatch(relatos.at(-1)!, /privado/);
  player.reproduzir();
  assert.equal(tentativas, 2);
});

test("erro 4 do elemento chega ao diagnóstico e o ouvinte sai ao fechar", t => {
  const { video, player, falhas } = simular(async () => {});
  t.after(() => player.fechar());
  Object.assign(video, { error: { code: 4 } });
  video.dispatchEvent(new Event("error"));
  player.fechar();
  video.dispatchEvent(new Event("error"));
  assert.deepEqual(falhas, [4]);
});
