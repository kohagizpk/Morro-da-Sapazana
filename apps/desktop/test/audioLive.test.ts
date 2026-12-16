// Áudio candidato da Live (1.1e.2) com o Rust simulado. Nenhum som real.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AudioLive,
  DURACAO_SOM_MS,
  FREQUENCIA_SOM,
  lerOpcoes,
  textoAviso,
  TEXTOS_AVISO,
  VOLUME_SOM,
  type Chamar,
} from "../src/diagnostico/audioLive.ts";
import type { Relogio } from "../src/diagnostico/midia.ts";

class RelogioFalso implements Relogio {
  #proximo = 1;
  readonly pendentes = new Map<number, { acao: () => void; ms: number }>();
  agendar(acao: () => void, ms: number) {
    const id = this.#proximo++;
    this.pendentes.set(id, { acao, ms });
    return id;
  }
  cancelar(id: unknown) {
    this.pendentes.delete(id as number);
  }
  passo() {
    const agora = [...this.pendentes.values()];
    this.pendentes.clear();
    for (const { acao } of agora) acao();
  }
}

const LISTA = [
  { opcao: 0, nome: "Jogo", recusa: null },
  { opcao: 1, nome: "Duvidoso", recusa: "processo-desconhecido" },
];

function montar(respostas: Partial<Record<string, (args?: Record<string, unknown>) => unknown>> = {}) {
  const chamadas: [string, Record<string, unknown> | undefined][] = [];
  const padrao: Record<string, (args?: Record<string, unknown>) => unknown> = {
    audio_live_listar: () => LISTA,
    audio_live_iniciar: () => null,
    audio_live_estado: () => ({ ativa: true, rms: 0.2, pico: 0.3, motivo: null }),
    audio_live_parar: () => null,
  };
  const chamar: Chamar = async (comando, args) => {
    chamadas.push([comando, args]);
    return (respostas[comando] ?? padrao[comando])!(args);
  };
  const tons: { freq: number; volume: number; parado: boolean }[] = [];
  const relogio = new RelogioFalso();
  const audio = new AudioLive(
    chamar,
    (freq, volume) => {
      const tom = { freq, volume, parado: false };
      tons.push(tom);
      return { parar: () => void (tom.parado = true) };
    },
    relogio,
  );
  const comandos = () => chamadas.map(([c]) => c);
  return { audio, chamadas, comandos, tons, relogio };
}

const esperar = () => new Promise((r) => setImmediate(r));

async function ativar(t = montar()) {
  await t.audio.listar();
  t.audio.escolher(0);
  t.audio.pedirConfirmacao();
  await t.audio.confirmar();
  return t;
}

describe("lista de fontes", () => {
  it("aceita só posição, nome curto e código de recusa", () => {
    const lista = lerOpcoes([
      { opcao: 0, nome: "Jogo\u0007" + "x".repeat(80), recusa: null, id: 99, serial: 5 },
      { opcao: 1, nome: "Duvidoso", recusa: "Texto livre com espaços" },
      { opcao: "2", nome: "Sem número" },
      null,
      { opcao: 3, nome: "" },
    ]);
    assert.deepEqual(lista, [
      { opcao: 0, nome: "Jogo" + "x".repeat(44), recusa: null },
      { opcao: 1, nome: "Duvidoso", recusa: "erro" },
      { opcao: 3, nome: "Aplicativo sem nome", recusa: null },
    ]);
    assert.deepEqual(lerOpcoes("não é lista"), []);
  });

  it("fonte recusada não pode ser escolhida", async () => {
    const t = montar();
    await t.audio.listar();
    t.audio.escolher(1);
    t.audio.pedirConfirmacao();
    assert.equal(t.audio.estado().escolhida, null);
    assert.equal(t.audio.estado().fase, "escolhendo");
  });

  it("todo código do Rust tem texto", () => {
    for (const codigo of [
      "processo-desconhecido", "mistura-do-sistema", "sem-portas", "fonte-sumiu", "fonte-mudou",
      "ligacao-estranha", "sem-ligacao", "captura-sumiu", "captura-nao-abriu", "ligacao-falhou",
      "canais", "sem-pipewire", "opcao-invalida", "origem-invalida",
      // Windows (1.1e.3)
      "webview-alheia", "inclui-o-sapazana", "sem-suporte", "sem-com", "sem-sessoes", "sem-processos",
    ]) {
      assert.ok(TEXTOS_AVISO[codigo], codigo);
    }
    assert.equal(textoAviso("desconhecido"), TEXTOS_AVISO.erro);
  });

  it("sem o comando nativo avisa onde o medidor existe", async () => {
    const t = montar({ audio_live_listar: () => Promise.reject("Command audio_live_listar not found") });
    await t.audio.listar();
    assert.equal(t.audio.estado().aviso, "indisponivel");
  });
});

describe("confirmação antes de medir", () => {
  it("escolher e cancelar não mede nada", async () => {
    const t = montar();
    await t.audio.listar();
    t.audio.escolher(0);
    t.audio.pedirConfirmacao();
    assert.equal(t.audio.estado().fase, "confirmando");
    t.audio.cancelar();
    await t.audio.confirmar();
    assert.equal(t.audio.estado().fase, "escolhendo");
    assert.deepEqual(t.comandos(), ["audio_live_listar"]);
  });

  it("confirmar mede a opção escolhida e lê só níveis", async () => {
    const t = await ativar();
    assert.deepEqual(t.chamadas[1], ["audio_live_iniciar", { opcao: 0 }]);
    assert.equal(t.audio.estado().fase, "ativa");
    t.relogio.passo();
    await esperar();
    assert.equal(t.audio.estado().rms, 0.2);
    assert.equal(t.audio.estado().pico, 0.3);
  });

  it("recusa do Rust ao iniciar vira aviso, sem medir", async () => {
    const t = await ativar(montar({ audio_live_iniciar: () => Promise.reject("fonte-mudou") }));
    assert.equal(t.audio.estado().fase, "parado");
    assert.equal(t.audio.estado().aviso, "fonte-mudou");
    assert.equal(t.relogio.pendentes.size, 0);
  });
});

describe("fonte perdida e limpeza", () => {
  it("fonte que some para a medição e não escolhe outra", async () => {
    let ativa = true;
    const t = await ativar(montar({ audio_live_estado: () => (ativa ? { ativa: true, rms: 0.1, pico: 0.1 } : { ativa: false, motivo: "fonte-sumiu" }) }));
    t.relogio.passo();
    await esperar();
    ativa = false;
    t.relogio.passo();
    await esperar();
    const e = t.audio.estado();
    assert.equal(e.fase, "parado");
    assert.equal(e.aviso, "fonte-sumiu");
    assert.equal(e.rms, 0);
    assert.deepEqual(e.opcoes, []);
    assert.equal(t.relogio.pendentes.size, 0);
    assert.equal(t.comandos().filter((c) => c === "audio_live_iniciar").length, 1);
  });

  it("parar encerra no Rust e ignora leitura atrasada", async () => {
    let soltar = (_: unknown) => {};
    const t = await ativar(montar({ audio_live_estado: () => new Promise((r) => (soltar = r)) }));
    t.relogio.passo();
    t.audio.parar();
    soltar({ ativa: true, rms: 0.9, pico: 0.9 });
    await esperar();
    assert.equal(t.audio.estado().fase, "parado");
    assert.equal(t.audio.estado().rms, 0);
    assert.ok(t.comandos().includes("audio_live_parar"));
    assert.equal(t.relogio.pendentes.size, 0);
  });

  it("voltar durante a medição limpa tudo, inclusive o som de teste", async () => {
    const t = await ativar();
    t.audio.avisarSom();
    t.audio.tocarSom();
    t.audio.destruir();
    assert.equal(t.audio.estado().fase, "parado");
    assert.equal(t.audio.estado().som, "parado");
    assert.equal(t.tons[0]!.parado, true);
    assert.equal(t.relogio.pendentes.size, 0);
    assert.ok(t.comandos().includes("audio_live_parar"));
  });

  it("início atrasado depois de voltar não reativa", async () => {
    let soltar = (_: unknown) => {};
    const t = montar({ audio_live_iniciar: () => new Promise((r) => (soltar = r)) });
    await t.audio.listar();
    t.audio.escolher(0);
    t.audio.pedirConfirmacao();
    const iniciando = t.audio.confirmar();
    t.audio.destruir();
    const antes = t.comandos().filter((c) => c === "audio_live_parar").length;
    soltar(null);
    await iniciando;
    assert.equal(t.audio.estado().fase, "parado");
    // O Rust pode ter recebido o parar antes de terminar de iniciar.
    assert.equal(t.comandos().filter((c) => c === "audio_live_parar").length, antes + 1);
    assert.equal(t.relogio.pendentes.size, 0);
  });
});

describe("som de teste", () => {
  it("avisa antes e cancelar não toca", () => {
    const t = montar();
    t.audio.tocarSom();
    assert.equal(t.tons.length, 0);
    t.audio.avisarSom();
    assert.equal(t.audio.estado().som, "avisando");
    t.audio.pararSom();
    t.audio.tocarSom();
    assert.equal(t.tons.length, 0);
  });

  it("toca baixo, curto, e pode ser interrompido", () => {
    const t = montar();
    t.audio.avisarSom();
    t.audio.tocarSom();
    assert.deepEqual([t.tons[0]!.freq, t.tons[0]!.volume], [FREQUENCIA_SOM, VOLUME_SOM]);
    assert.ok(VOLUME_SOM <= 0.1);
    assert.deepEqual([...t.relogio.pendentes.values()].map((p) => p.ms), [DURACAO_SOM_MS]);
    t.relogio.passo();
    assert.equal(t.tons[0]!.parado, true);
    assert.equal(t.audio.estado().som, "parado");

    t.audio.avisarSom();
    t.audio.tocarSom();
    t.audio.pararSom();
    assert.equal(t.tons[1]!.parado, true);
    assert.equal(t.relogio.pendentes.size, 0);
  });
});

describe("falha na consulta do medidor", () => {
  it("pede ao Rust para parar se a consulta falha", async () => {
    const t = await ativar(montar({ audio_live_estado: () => Promise.reject("sem-pipewire") }));
    t.relogio.passo();
    await esperar();
    assert.equal(t.comandos().at(-1), "audio_live_parar");
    assert.equal(t.audio.estado().aviso, "sem-pipewire");
    assert.equal(t.relogio.pendentes.size, 0);
  });

  it("avisa quando não consegue confirmar o encerramento", async () => {
    const t = await ativar(montar({
      audio_live_estado: () => null,
      audio_live_parar: () => Promise.reject("erro"),
    }));
    t.relogio.passo();
    await esperar();
    assert.equal(t.audio.estado().aviso, "parada-incerta");
  });
});

it("selecionar nomes repetidamente não inicia o WASAPI nem consulta o Rust de novo", async () => {
  const t = montar({ audio_live_listar: () => [
    { opcao: 0, nome: "Player", recusa: null },
    { opcao: 1, nome: "Jogo", recusa: null },
  ] });
  await t.audio.listar();
  for (const opcao of [1, 0, 1]) {
    t.audio.escolher(opcao);
    assert.equal(t.audio.estado().escolhida, opcao);
    assert.equal(t.audio.estado().fase, "escolhendo");
  }
  assert.deepEqual(t.comandos(), ["audio_live_listar"]);
});
