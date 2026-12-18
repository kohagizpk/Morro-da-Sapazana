import assert from "node:assert/strict";
import { it } from "node:test";
import { lerComandoWs } from "@sapazana/shared";
import { acompanharAtividade, INATIVIDADE_MS } from "../src/presenca.ts";

it("ausência usa cinco minutos desde o último uso, volta uma vez e cancela ao sair", () => {
  let agora = 0;
  let tarefa = () => {};
  let prazo = 0;
  const estados: string[] = [];
  const monitor = acompanharAtividade({
    agora: () => agora,
    agendar(f, ms) {
      prazo = agora + ms;
      tarefa = f;
      return prazo;
    },
    cancelar(id) {
      assert.equal(id, prazo);
      prazo = 0;
    },
  }, (p) => estados.push(p));
  assert.equal(prazo, 300_000);
  agora = 290_000;
  monitor.atividade();
  agora = INATIVIDADE_MS;
  tarefa();
  assert.deepEqual(estados, []);
  assert.equal(prazo, 590_000);
  agora = prazo;
  tarefa();
  assert.deepEqual(estados, ["away"]);
  monitor.atividade();
  monitor.atividade();
  assert.deepEqual(estados, ["away", "online"]);
  monitor.encerrar();
  tarefa();
  assert.equal(prazo, 0);
  assert.deepEqual(estados, ["away", "online"]);
});

it("presença aceita apenas os três estados e nunca um id indicado pelo cliente", () => {
  for (const status of ["online", "away", "dnd"]) {
    const comando = { type: "presence.set", status };
    assert.deepEqual(lerComandoWs(JSON.stringify(comando)), comando);
    assert.equal(lerComandoWs(JSON.stringify({ ...comando, userId: "outra" })), null);
  }
  for (const status of ["invisible", "offline", null, true, 1]) {
    assert.equal(lerComandoWs(JSON.stringify({ type: "presence.set", status })), null);
  }
});
