import assert from "node:assert/strict";
import { test } from "node:test";
import audio from "../audio.js";

test("sem pw-cat a captura falha sem derrubar o app nem deixar temporizador ativo", async () => {
  const antes = process.env.PATH;
  try {
    process.env.PATH = "";
    await assert.rejects(audio.transmitir(0, () => assert.fail("sem áudio")), { code: "ENOENT" });
  } finally {
    process.env.PATH = antes;
    audio.parar();
  }
});

test("inclui aplicativos PipeWire nativos (pipewire.sec.pid) e exclui o próprio Sapazana", () => {
  const dump = [
    { id: 10, type: "PipeWire:Interface:Client", info: { props: { "pipewire.sec.pid": "4242" } } },
    { id: 11, type: "PipeWire:Interface:Client", info: { props: { "pipewire.sec.pid": "9001" } } },
    { id: 20, type: "PipeWire:Interface:Node", info: { props: { "media.class": "Stream/Output/Audio", "client.id": 10, "application.name": "Sapazana" } } },
    { id: 21, type: "PipeWire:Interface:Node", info: { props: { "media.class": "Stream/Output/Audio", "client.id": 11, "application.name": "Jogo Nativo" } } },
    { id: 22, type: "PipeWire:Interface:Node", info: { props: { "media.class": "Stream/Output/Audio", "application.process.id": "7777", "application.name": "Pulse App" } } },
  ];
  const encontrados = audio.saidasDeOutros(dump, new Set([4242]));
  assert.deepEqual(
    encontrados.map(({ objeto, pid }) => [objeto.id, pid]),
    [
      [21, 9001],
      [22, 7777],
    ],
  );
});
