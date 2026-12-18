// 2.1 · Motor da chamada com conexões e microfone falsos (o Node não tem WebRTC).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Chamada, type PortaChamada } from "../src/chamada.ts";

const S = "0b8c1f7e-1111-4222-8333-944455556666";
const C = "1b8c1f7e-1111-4222-8333-944455556666";
const ANA = "2b8c1f7e-1111-4222-8333-944455556666";
const BIA = "3b8c1f7e-1111-4222-8333-944455556666";
const tick = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

class ConexaoFalsa {
  static todas: ConexaoFalsa[] = [];
  ouvintes = new Map<string, ((e: unknown) => void)[]>();
  trilhas: unknown[] = [];
  fechada = false;
  localDescription: { type: string; sdp: string } | null = null;
  remota: { type: string; sdp: string } | null = null;
  iceGatheringState = "new";
  connectionState = "new";
  signalingState = "stable";
  constructor() {
    ConexaoFalsa.todas.push(this);
  }
  addTrack(trilha: unknown) {
    this.trilhas.push(trilha);
  }
  close() {
    this.fechada = true;
  }
  async createOffer() {
    return { type: "offer", sdp: "oferta" };
  }
  async createAnswer() {
    return { type: "answer", sdp: "resposta" };
  }
  async setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
    this.signalingState = d.type === "offer" ? "have-local-offer" : "stable";
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remota = d;
    this.signalingState = d.type === "offer" ? "have-remote-offer" : "stable";
  }
  addEventListener(tipo: string, f: (e: unknown) => void) {
    this.ouvintes.set(tipo, [...(this.ouvintes.get(tipo) ?? []), f]);
  }
  disparar(tipo: string, e: unknown = {}) {
    for (const f of this.ouvintes.get(tipo) ?? []) f(e);
  }
  juntou() {
    this.iceGatheringState = "complete";
    this.disparar("icegatheringstatechange");
  }
  estado(e: string) {
    this.connectionState = e;
    this.disparar("connectionstatechange");
  }
}

function montar(opcoes: { microfone?: "ok" | "negado"; enviar?: boolean } = {}) {
  ConexaoFalsa.todas = [];
  const enviados: Record<string, unknown>[] = [];
  const trilha = { enabled: true, parada: false, stop() { this.parada = true; } };
  const agendados = new Map<number, () => void>();
  let proximo = 0;
  const porta: PortaChamada = {
    enviar: (c) => {
      enviados.push(c as Record<string, unknown>);
      return opcoes.enviar ?? true;
    },
    criarConexao: () => new ConexaoFalsa() as never,
    microfone: async () => {
      if (opcoes.microfone === "negado") throw new Error("NotAllowedError");
      return { getTracks: () => [trilha], getAudioTracks: () => [trilha] } as never;
    },
    agendar: (acao) => {
      agendados.set(++proximo, acao);
      return proximo;
    },
    cancelar: (id) => agendados.delete(id as number),
    avisar: () => {},
  };
  const chamada = new Chamada(porta);
  const correrPrazos = () => {
    for (const [id, acao] of [...agendados]) {
      agendados.delete(id);
      acao();
    }
  };
  return { chamada, enviados, trilha, correrPrazos };
}

describe("2.1 · motor da chamada", () => {
  it("entra, oferece a quem já estava com os candidatos juntos e aceita a resposta", async () => {
    const { chamada, enviados, trilha } = montar();
    await chamada.entrar(S, C);
    assert.deepEqual(enviados, [{ type: "call.join", serverId: S, channelId: C }]);
    assert.equal(chamada.fase.fase, "entrando");

    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    const [conexao] = ConexaoFalsa.todas;
    assert.deepEqual(conexao.trilhas, [trilha], "manda o microfone");
    assert.equal(enviados.length, 1, "ainda juntando candidatos");
    conexao.juntou();
    await tick();
    assert.deepEqual(enviados[1], { type: "call.signal", to: ANA, description: { type: "offer", sdp: "oferta" } });

    chamada.receber({ type: "call.signal", from: ANA, description: { type: "answer", sdp: "r" } });
    await tick();
    assert.deepEqual(conexao.remota, { type: "answer", sdp: "r" });
    conexao.estado("connected");
    assert.equal(chamada.pessoas().get(ANA)?.estado, "conectado");

    chamada.alternarMudo();
    assert.equal(trilha.enabled, false);

    // A Ana saiu: a conexão com ela fecha.
    chamada.receber({ type: "calls.state", serverId: S, calls: [] });
    assert.equal(conexao.fechada, true);
    assert.equal(chamada.pessoas().size, 0);

    chamada.sair();
    assert.deepEqual(enviados.at(-1), { type: "call.leave" });
    assert.equal(trilha.parada, true, "solta o microfone");
    assert.deepEqual(chamada.fase, { fase: "fora" });
  });

  it("quem já estava responde a oferta; o prazo manda o que juntou; oferta nova troca a conexão", async () => {
    const { chamada, enviados, correrPrazos } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    chamada.receber({ type: "call.signal", from: BIA, description: { type: "offer", sdp: "o" } });
    await tick();
    correrPrazos();
    await tick();
    assert.deepEqual(enviados.at(-1), { type: "call.signal", to: BIA, description: { type: "answer", sdp: "resposta" } });

    const primeira = ConexaoFalsa.todas[0];
    chamada.receber({ type: "call.signal", from: BIA, description: { type: "offer", sdp: "o2" } });
    await tick();
    assert.equal(primeira.fechada, true);
    assert.equal(ConexaoFalsa.todas.length, 2);
  });

  it("falhou: quem ofereceu tenta de novo uma vez; depois fica falhou", async () => {
    const { chamada } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    ConexaoFalsa.todas[0].estado("failed");
    await tick();
    assert.equal(ConexaoFalsa.todas.length, 2, "refez a conexão");
    ConexaoFalsa.todas[1].estado("failed");
    await tick();
    assert.equal(ConexaoFalsa.todas.length, 2);
    assert.equal(chamada.pessoas().get(ANA)?.estado, "falhou");
  });

  it("erros: microfone negado, sem conexão, cheia, outra janela e queda do tempo real", async () => {
    let m = montar({ microfone: "negado" });
    await m.chamada.entrar(S, C);
    assert.deepEqual(m.chamada.fase, { fase: "fora", erro: "microfone" });
    assert.deepEqual(m.enviados, []);

    m = montar({ enviar: false });
    await m.chamada.entrar(S, C);
    assert.deepEqual(m.chamada.fase, { fase: "fora", erro: "sem-conexao" });
    assert.equal(m.trilha.parada, true);

    m = montar();
    await m.chamada.entrar(S, C);
    m.chamada.receber({ type: "call.error", serverId: S, channelId: C, error: "full" });
    assert.deepEqual(m.chamada.fase, { fase: "fora", erro: "cheia" });

    m = montar();
    await m.chamada.entrar(S, C);
    m.chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    m.chamada.receber({ type: "call.left", reason: "elsewhere" });
    assert.deepEqual(m.chamada.fase, { fase: "fora", erro: "outra-janela" });
    assert.equal(ConexaoFalsa.todas[0].fechada, true);

    m = montar();
    await m.chamada.entrar(S, C);
    m.chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    m.chamada.receber({ type: "reconectou" });
    assert.deepEqual(m.chamada.fase, { fase: "fora", erro: "caiu" });
  });

  it("guarda quem está em cada chamada do servidor e ignora sinais fora da chamada", async () => {
    const { chamada, enviados } = montar();
    chamada.acompanhar(S);
    assert.deepEqual(enviados, [{ type: "calls.get", serverId: S }]);
    chamada.receber({ type: "calls.state", serverId: S, calls: [{ channelId: C, participants: [ANA, BIA] }] });
    assert.deepEqual(chamada.chamadasDo(S), [{ channelId: C, participants: [ANA, BIA] }]);
    chamada.receber({ type: "call.signal", from: ANA, description: { type: "offer", sdp: "o" } });
    await tick();
    assert.equal(ConexaoFalsa.todas.length, 0);
  });
});
