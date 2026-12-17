// Áudio candidato da Live (1.1e.2) com o Rust simulado. Nenhum som real.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AudioLive,
  estatisticasRecebidas,
  Contador,
  DURACAO_SOM_MS,
  lerQuadro,
  FREQUENCIA_SOM,
  lerOpcoes,
  textoAviso,
  TEXTOS_AVISO,
  VOLUME_SOM,
  type AbrirPonte,
  type Chamar,
  type Ponte,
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

function montar(respostas: Partial<Record<string, (args?: Record<string, unknown>) => unknown>> = {}, abrirPonte?: AbrirPonte) {
  const chamadas: [string, Record<string, unknown> | undefined][] = [];
  const padrao: Record<string, (args?: Record<string, unknown>) => unknown> = {
    audio_live_listar: () => LISTA,
    audio_live_iniciar: () => null,
    audio_live_transmitir: () => null,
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
      return { parar: () => { tom.parado = true; } };
    },
    relogio,
    abrirPonte,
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
      // Ponte da Live (1.1e.4a e 15A)
      "ponte-fechou", "monitor-sumiu", "monitor-atrasado", "monitor-invalido",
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

// ── 1.1e.4a · Ponte da trilha da Live ──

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
    assert.deepEqual([...q!.amostras], [0.25, -0.5]);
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

function ponteFalsa() {
  const p = { fechada: 0 };
  const ponte: Ponte = {
    canal: "canal-1",
    trilha: {} as MediaStreamTrack,
    metricas: () => ({ recebidos: 0, perdidos: 0, atrasoMs: 0, faltas: 0, descartes: 0, faltaMs: 0, maiorFaltaMs: 0, filaMs: 0 }),
    fechar: () => void p.fechada++,
  };
  return { ponte, p };
}

async function enviar(t: ReturnType<typeof montar>) {
  await t.audio.listar();
  t.audio.escolher(0);
  t.audio.pedirConfirmacao();
  await t.audio.confirmar(true);
}

describe("envio pela Live local", () => {
  it("abre a ponte e entrega o canal ao Rust junto com a posição", async () => {
    const { ponte, p } = ponteFalsa();
    const t = montar({}, async () => ponte);
    await enviar(t);
    assert.deepEqual(t.chamadas.at(-1), ["audio_live_transmitir", { opcao: 0, canal: "canal-1" }]);
    assert.equal(t.audio.estado().fase, "ativa");
    assert.equal(t.audio.estado().ponte, ponte);
    assert.ok(!t.comandos().includes("audio_live_iniciar"));
    t.audio.parar();
    assert.equal(p.fechada, 1);
    assert.equal(t.audio.estado().ponte, null);
  });

  it("medir sem enviar não abre a ponte", async () => {
    let abertas = 0;
    const t = montar({}, async () => (abertas++, ponteFalsa().ponte));
    await ativar(t);
    assert.equal(abertas, 0);
    assert.equal(t.audio.estado().ponte, null);
  });

  it("fecha a ponte quando o Rust recusa", async () => {
    const { ponte, p } = ponteFalsa();
    const t = montar({ audio_live_transmitir: () => Promise.reject("fonte-sumiu") }, async () => ponte);
    await enviar(t);
    assert.equal(p.fechada, 1);
    assert.equal(t.audio.estado().aviso, "fonte-sumiu");
  });

  it("ponte indisponível não chama o Rust", async () => {
    const t = montar({}, () => Promise.reject("taxa-diferente"));
    await enviar(t);
    assert.equal(t.audio.estado().aviso, "taxa-diferente");
    assert.ok(!t.comandos().includes("audio_live_transmitir"));
  });

  it("parar enquanto a ponte abre: fecha a ponte e não transmite", async () => {
    const { ponte, p } = ponteFalsa();
    let abrir!: (x: Ponte) => void;
    const t = montar({}, () => new Promise((r) => (abrir = r)));
    await t.audio.listar();
    t.audio.escolher(0);
    t.audio.pedirConfirmacao();
    const pedido = t.audio.confirmar(true);
    t.audio.parar();
    abrir(ponte);
    await pedido;
    assert.equal(p.fechada, 1);
    assert.ok(!t.comandos().includes("audio_live_transmitir"));
  });

  it("parar enquanto o Rust liga: fecha a ponte uma vez e pede parada", async () => {
    const { ponte, p } = ponteFalsa();
    let ligar!: () => void;
    const t = montar({ audio_live_transmitir: () => new Promise<void>((r) => (ligar = r)) }, async () => ponte);
    await t.audio.listar();
    t.audio.escolher(0);
    t.audio.pedirConfirmacao();
    const pedido = t.audio.confirmar(true);
    await esperar();
    t.audio.parar();
    ligar();
    await pedido;
    assert.equal(p.fechada, 1);
    assert.equal(t.comandos().filter((c) => c === "audio_live_parar").length, 2);
    assert.equal(t.audio.estado().fase, "parado");
  });

  it("fonte perdida durante o envio fecha a ponte e avisa", async () => {
    const { ponte, p } = ponteFalsa();
    const t = montar({ audio_live_estado: () => ({ ativa: false, motivo: "ligacao-estranha" }) }, async () => ponte);
    await enviar(t);
    t.relogio.passo();
    await esperar();
    await esperar();
    assert.equal(p.fechada, 1);
    assert.equal(t.audio.estado().aviso, "ligacao-estranha");
    assert.equal(t.audio.estado().ponte, null);
  });
});

it("distingue estatísticas ausentes de zero pacotes perdidos", () => {
  const relatorio = new Map<string, Record<string, unknown>>();
  assert.deepEqual(estatisticasRecebidas(relatorio), { bufferMs: null, perdidosRtp: null });
  relatorio.set("voz", { type: "outbound-rtp", packetsLost: 5 });
  relatorio.set("live", { type: "inbound-rtp", packetsLost: 0 });
  assert.deepEqual(estatisticasRecebidas(relatorio), { bufferMs: null, perdidosRtp: 0 });
  relatorio.set("live", { type: "inbound-rtp", jitterBufferDelay: 0.5, jitterBufferEmittedCount: 10 });
  assert.deepEqual(estatisticasRecebidas(relatorio), { bufferMs: 50, perdidosRtp: null });
});
