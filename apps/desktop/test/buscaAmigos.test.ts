import assert from "node:assert/strict";
import { it } from "node:test";
import type { Amizade } from "../src/api.ts";
import { filtrarAmigos } from "../src/buscaAmigos.ts";

it("mostra todos sem busca e filtra por trecho do nome ou @ a cada edição", () => {
  const amigos: Amizade[] = [
    { id: "1", since: "", user: { id: "a", username: "bia_sapos", displayName: "Bía Souza" } },
    { id: "2", since: "", user: { id: "b", username: "caio", displayName: "Caio Dias" } },
  ];
  assert.deepEqual(filtrarAmigos(amigos, ""), amigos);
  assert.deepEqual(filtrarAmigos(amigos, "ia"), amigos);
  assert.deepEqual(filtrarAmigos(amigos, "iaz"), []);
  assert.deepEqual(filtrarAmigos(amigos, " BIA "), [amigos[0]]);
  assert.deepEqual(filtrarAmigos(amigos, "@SAP"), [amigos[0]]);
  assert.deepEqual(filtrarAmigos(amigos, ""), amigos);
});
