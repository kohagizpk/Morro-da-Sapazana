// 2.1 · Motor da chamada com conexões e microfone falsos (o Node não tem WebRTC).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHAT_GUARDADO, Chamada, DURACAO_AVISO_SOM_MS, type PortaChamada, vozMaisClara } from "../src/chamada.ts";
import type { PortaSoundboard } from "../src/soundboard.ts";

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
  removidos: unknown[] = [];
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
    const enviador = {
      trilha,
      trocadas: [] as unknown[],
      replaceTrack: async (nova: unknown) => void enviador.trocadas.push(nova),
    };
    return enviador;
  }
  getTransceivers() {
    return [];
  }
  removeTrack(enviador: unknown) {
    this.removidos.push(enviador);
  }
  get remoteDescription() {
    return this.remota;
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

function novaTrilha(kind: string) {
  return {
    kind,
    enabled: true,
    parada: false,
    stop() {
      this.parada = true;
    },
    addEventListener(tipo: string, f: () => void) {
      if (tipo === "ended") this.encerrar = f;
    },
    encerrar: () => {},
  };
}

function fluxoDeVideo(trilha: ReturnType<typeof novaTrilha>, comSom = false) {
  const som = novaTrilha("audio");
  const todas = comSom ? [trilha, som] : [trilha];
  return {
    getTracks: () => todas,
    getVideoTracks: () => [trilha],
    getAudioTracks: () => todas.filter((t) => t.kind === "audio"),
    addTrack: (t: ReturnType<typeof novaTrilha>) => todas.push(t),
  } as never;
}

function montar(opcoes: { microfone?: "ok" | "negado"; enviar?: boolean; sons?: PortaSoundboard } = {}) {
  ConexaoFalsa.todas = [];
  const enviados: Record<string, unknown>[] = [];
  const trilha = {
    enabled: true,
    parada: false,
    stop() {
      this.parada = true;
    },
    addEventListener() {},
  };
  const pedidos: (string | null)[] = [];
  const telas: unknown[] = [];
  const videos = { camera: novaTrilha("video"), tela: novaTrilha("video") };
  const agendados = new Map<number, () => void>();
  let proximo = 0;
  const porta: PortaChamada = {
    enviar: (c) => {
      enviados.push(c as Record<string, unknown>);
      return opcoes.enviar ?? true;
    },
    criarConexao: () => new ConexaoFalsa() as never,
    microfone: async (id) => {
      pedidos.push(id);
      if (opcoes.microfone === "negado") throw new Error("NotAllowedError");
      return { getTracks: () => [trilha], getAudioTracks: () => [trilha] } as never;
    },
    camera: async () => fluxoDeVideo(videos.camera),
    tela: async (o) => {
      telas.push(o);
      return fluxoDeVideo(videos.tela, o.som);
    },
    agendar: (acao) => {
      agendados.set(++proximo, acao);
      return proximo;
    },
    cancelar: (id) => agendados.delete(id as number),
    avisar: () => {},
    ...(opcoes.sons ? { sons: opcoes.sons } : {}),
  };
  const chamada = new Chamada(porta);
  const correrPrazos = () => {
    for (const [id, acao] of [...agendados]) {
      agendados.delete(id);
      acao();
    }
  };
  return { chamada, porta, enviados, trilha, correrPrazos, pedidos, telas, videos };
}

describe("2.1 · motor da chamada", () => {
  it("entra, oferece a quem já estava com os candidatos juntos e aceita a resposta", async () => {
    const { chamada, enviados, trilha } = montar();
    await chamada.entrar(S, C);
    assert.deepEqual(enviados, [{ type: "call.chat.enable" }, { type: "call.join", serverId: S, channelId: C }]);
    assert.equal(chamada.fase.fase, "entrando");

    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    const [conexao] = ConexaoFalsa.todas;
    assert.deepEqual(conexao.trilhas, [trilha], "manda o microfone");
    // Ao entrar, diz que entende "call.watching" (ainda sem assistir ninguém).
    assert.deepEqual(enviados[2], { type: "call.watching", ids: [] });
    assert.equal(enviados.length, 3, "ainda juntando candidatos");
    conexao.juntou();
    await tick();
    assert.deepEqual(enviados[3], { type: "call.signal", to: ANA, description: { type: "offer", sdp: "oferta" } });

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

  it("cada queda depois de conectar tem direito a uma nova tentativa", async () => {
    const { chamada } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    for (const n of [0, 1, 2]) {
      ConexaoFalsa.todas[n].estado("connected");
      ConexaoFalsa.todas[n].estado("failed");
      await tick();
      assert.equal(ConexaoFalsa.todas.length, n + 2, "refez a conexão");
    }
  });

  it("queda do tempo real: volta sozinha ao mesmo canal, ainda no mudo", async () => {
    const { chamada, enviados, trilha } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    chamada.alternarMudo();
    const antes = enviados.length;
    chamada.receber({ type: "reconectou" });
    await tick();
    assert.equal(ConexaoFalsa.todas[0].fechada, true);
    assert.deepEqual(chamada.fase, { fase: "entrando", serverId: S, channelId: C });
    assert.deepEqual(enviados.slice(antes), [{ type: "call.chat.enable" }, { type: "call.join", serverId: S, channelId: C }]);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    assert.equal(chamada.fase.fase, "dentro");
    assert.equal(chamada.mudo, true);
    assert.equal(trilha.enabled, false);
    assert.deepEqual(enviados.at(-1), { type: "call.status", muted: true, deafened: false });

    // O computador dormiu no meio: não reabre o microfone sozinho.
    const agora = Date.now;
    try {
      Date.now = () => agora() + 10 * 60_000;
      chamada.receber({ type: "reconectou" });
    } finally {
      Date.now = agora;
    }
    assert.deepEqual(chamada.fase, { fase: "fora", erro: "caiu" });

    // Fora de uma chamada, a reconexão não entra em nenhuma.
    chamada.sair();
    chamada.receber({ type: "reconectou" });
    assert.equal(chamada.fase.fase, "fora");
  });

  it("erros: microfone negado, sem conexão, cheia e outra janela", async () => {
    let m = montar({ microfone: "negado" });
    await m.chamada.entrar(S, C);
    assert.deepEqual(m.chamada.fase, { fase: "fora", erro: "microfone" });
    assert.deepEqual(m.enviados, []);

    // WebView sem WebRTC (WebKitGTK do Ubuntu no AppImage): avisa sem nem pedir o microfone.
    m = montar();
    const semWebrtc = new Chamada({ ...m.porta, temWebrtc: () => false });
    await semWebrtc.entrar(S, C);
    assert.deepEqual(semWebrtc.fase, { fase: "fora", erro: "sem-webrtc" });
    assert.deepEqual(m.pedidos, []);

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
  });

  it("guarda quem está em cada chamada do servidor e ignora sinais fora da chamada", async () => {
    const { chamada, enviados } = montar();
    chamada.acompanhar(S);
    assert.deepEqual(enviados, [{ type: "call.info.enable" }, { type: "calls.get", serverId: S }]);
    chamada.receber({ type: "calls.state", serverId: S, calls: [{ channelId: C, participants: [ANA, BIA] }] });
    assert.deepEqual(chamada.chamadasDo(S), [{ channelId: C, participants: [ANA, BIA] }]);
    chamada.receber({ type: "call.signal", from: ANA, description: { type: "offer", sdp: "o" } });
    await tick();
    assert.equal(ConexaoFalsa.todas.length, 0);
  });

  it("ensurdecer fecha o microfone e voltar do mudo também volta a ouvir", async () => {
    const { chamada, trilha } = montar();
    await chamada.entrar(S, C);
    chamada.alternarMudo();
    assert.equal(trilha.enabled, false);
    chamada.alternarSurdo();
    assert.equal(chamada.surdo, true);
    chamada.alternarMudo();
    assert.equal(chamada.surdo, false);
    assert.equal(chamada.mudo, true, "continua no mudo de antes");
    assert.equal(trilha.enabled, false);
    chamada.alternarMudo();
    assert.equal(trilha.enabled, true);
    chamada.alternarSurdo();
    chamada.alternarSurdo();
    assert.equal(trilha.enabled, true);
  });

  it("troca o microfone sem derrubar a conexão e lembra o escolhido para a próxima chamada", async () => {
    const { chamada, pedidos } = montar();
    await chamada.trocarMicrofone("fone-2");
    assert.deepEqual(pedidos, [], "fora da chamada só guarda a escolha");
    await chamada.entrar(S, C);
    assert.deepEqual(pedidos, ["fone-2"]);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    assert.equal(await chamada.trocarMicrofone(null), true);
    assert.deepEqual(pedidos, ["fone-2", null]);
    const enviador = ConexaoFalsa.todas[0];
    assert.equal(enviador.fechada, false);
  });

  it("Live: se a captura de tela não entrega imagem, não começa e avisa", async () => {
    const m = montar();
    const parada: boolean[] = [];
    const chamada = new Chamada({
      ...m.porta,
      imagemChega: async (fluxo) => {
        parada.push(fluxo.getTracks().length > 0);
        return false;
      },
    });
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    await tick();
    assert.equal(await chamada.iniciarLive({ superficie: "monitor", som: false }), false);
    assert.equal(chamada.liveLocal, null);
    assert.equal(chamada.erroMidia, "live-sem-imagem");
    assert.deepEqual(parada, [true]);
  });

  it("liga a câmera e a Live com renegociação sobre a mesma conexão, e desliga", async () => {
    const { chamada, enviados, videos, telas } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    const [conexao] = ConexaoFalsa.todas;
    conexao.juntou();
    await tick();
    chamada.receber({ type: "call.signal", from: ANA, description: { type: "answer", sdp: "r" } });
    await tick();
    assert.equal(conexao.signalingState, "stable");
    const antes = enviados.length;

    assert.equal(await chamada.ligarCamera(), true);
    await tick();
    assert.equal(conexao.trilhas.length, 2, "câmera entrou na mesma conexão");
    assert.deepEqual(enviados.at(-1), { type: "call.signal", to: ANA, description: { type: "offer", sdp: "oferta" } });
    assert.equal(enviados.length, antes + 1);

    chamada.definirModeracao(null, BIA);
    // Ligou a Live no meio da negociação: espera a resposta e negocia de novo.
    assert.equal(await chamada.iniciarLive({ superficie: "window", som: true }), true);
    assert.deepEqual(telas, [{ superficie: "window", som: true }]);
    assert.deepEqual(enviados.at(-1), { type: "call.watching", ids: [BIA] });
    chamada.receber({ type: "call.watching", from: ANA, ids: [BIA] });
    await tick();
    assert.equal(enviados.length, antes + 2, "ainda esperando a resposta da câmera");
    chamada.receber({ type: "call.signal", from: ANA, description: { type: "answer", sdp: "r2" } });
    await tick();
    assert.equal(conexao.trilhas.length, 4, "vídeo e som da Live");
    assert.equal(enviados.length, antes + 3);

    // O botão de parar do sistema encerra a Live.
    videos.tela.encerrar();
    assert.equal(chamada.liveLocal, null);
    assert.equal(conexao.removidos.length, 2);

    chamada.desligarCamera();
    assert.equal(chamada.cameraLocal, null);
    assert.equal(videos.camera.parada, true);
  });

  it("câmera recusada vira aviso; sair solta câmera e Live", async () => {
    const { chamada, videos } = montar();
    assert.equal(await chamada.ligarCamera(), false, "fora da chamada não liga");
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    await chamada.ligarCamera();
    await chamada.iniciarLive({ superficie: "monitor", som: false });
    chamada.sair();
    assert.equal(videos.camera.parada, true);
    assert.equal(videos.tela.parada, true);
    assert.equal(chamada.liveLocal, null);
  });

  it("oferta com o mesmo usuário ICE só renegocia; outro usuário troca a conexão", async () => {
    const { chamada, enviados } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    chamada.receber({ type: "call.signal", from: BIA, description: { type: "offer", sdp: "a=ice-ufrag:abc\r\n" } });
    await tick();
    ConexaoFalsa.todas[0].juntou();
    await tick();
    const antes = enviados.length;
    chamada.receber({ type: "call.signal", from: BIA, description: { type: "offer", sdp: "a=ice-ufrag:abc\r\nx" } });
    await tick();
    assert.equal(ConexaoFalsa.todas.length, 1, "mesma conexão");
    assert.equal(enviados.length, antes + 1);
    chamada.receber({ type: "call.signal", from: BIA, description: { type: "offer", sdp: "a=ice-ufrag:zzz\r\n" } });
    await tick();
    assert.equal(ConexaoFalsa.todas.length, 2, "outra conexão");
  });

  it("2.3 · chat: envia só dentro, guarda o que chega e esquece ao sair", async () => {
    const { chamada, enviados } = montar();
    assert.equal(chamada.enviarChat("antes"), false, "fora da chamada");
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.chat", from: ANA, text: "cedo demais", sentAt: "2026-12-18T10:00:00.000Z" });
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    assert.equal(chamada.enviarChat("oi"), true);
    assert.deepEqual(enviados.at(-1), { type: "call.chat", text: "oi" });
    chamada.receber({ type: "call.chat", from: ANA, text: "olá", sentAt: "2026-12-18T10:00:01.000Z" });
    assert.deepEqual(chamada.chat, [{ de: ANA, texto: "olá", em: "2026-12-18T10:00:01.000Z" }]);
    for (let i = 0; i < CHAT_GUARDADO + 5; i += 1)
      chamada.receber({ type: "call.chat", from: ANA, text: `${i}`, sentAt: "2026-12-18T10:00:02.000Z" });
    assert.equal(chamada.chat.length, CHAT_GUARDADO);
    assert.equal(chamada.chat.at(-1)?.texto, `${CHAT_GUARDADO + 4}`);
    chamada.sair();
    assert.deepEqual(chamada.chat, []);
  });

  it("2.7 · Juntos: começa, segue a sala, encerra e some ao sair", async () => {
    const { chamada, enviados } = montar();
    const video = { tipo: "youtube", id: "dQw4w9WgXcQ" } as const;
    assert.equal(chamada.definirJuntos(video, true, 0), false, "fora da chamada");
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    assert.equal(chamada.definirJuntos(video, true, -5), true);
    assert.deepEqual(enviados.at(-1), { type: "call.together", media: video, playing: true, position: 0 });
    assert.equal(chamada.juntos?.de, null, "começou aqui");

    chamada.receber({ type: "call.together", from: ANA, media: video, playing: false, position: 42 });
    assert.deepEqual([chamada.juntos?.de, chamada.juntos?.tocando, chamada.posicaoJuntos()], [ANA, false, 42]);
    chamada.receber({ type: "call.together", from: ANA, media: video, playing: true, position: 10 });
    const j = chamada.juntos;
    assert.equal(chamada.posicaoJuntos((j?.em ?? 0) + 3000), 13, "tocando, a posição anda");

    chamada.receber({ type: "call.together", from: ANA, media: null, playing: false, position: 0 });
    assert.equal(chamada.juntos, null);
    chamada.definirJuntos(video, true, 0);
    chamada.sair();
    assert.equal(chamada.juntos, null);
  });

  it("assistir a Live avisa o servidor; quem assiste; o Juntos só a dona encerra", async () => {
    const { chamada, enviados } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    chamada.assistirLive(ANA, true);
    assert.deepEqual(enviados.at(-1), { type: "call.watching", ids: [ANA] });
    chamada.receber({ type: "call.watching", from: ANA, ids: [BIA] });
    assert.deepEqual(chamada.espectadoresDe(BIA), [ANA]);
    assert.deepEqual(chamada.espectadoresDe(ANA), []);

    const video = { tipo: "youtube", id: "dQw4w9WgXcQ" } as const;
    chamada.receber({ type: "call.together", from: ANA, media: video, playing: true, position: 0, owner: ANA });
    assert.deepEqual([chamada.juntosEhMeu, chamada.assistindoJuntos], [false, false], "da Ana; ainda cinza");
    chamada.assistirJuntos(true);
    assert.equal(chamada.assistindoJuntos, true);
    chamada.definirJuntos(video, false, 3);
    assert.equal(chamada.juntosEhMeu, false, "pausar não torna minha");

    // A Ana saiu: qualquer um encerra, e quem ela assistia some.
    chamada.receber({ type: "calls.state", serverId: S, calls: [{ channelId: C, participants: [] }] });
    assert.equal(chamada.juntosEhMeu, true);
    assert.deepEqual(chamada.espectadoresDe(BIA), []);
    assert.equal(chamada.assistindoLive(ANA), false);

    // Começar outra mídia: é minha e já assisto.
    chamada.definirJuntos({ tipo: "youtube", id: "aaaaaaaaaaa" }, true, 0);
    assert.deepEqual([chamada.juntosEhMeu, chamada.assistindoJuntos], [true, true]);
    chamada.receber({ type: "call.together", from: BIA, media: { tipo: "youtube", id: "aaaaaaaaaaa" }, playing: false, position: 9, owner: BIA });
    assert.equal(chamada.juntosEhMeu, true, "a mesma mídia que coloquei continua minha");
  });

  it("administração: silêncio e ensurdecimento do servidor são forçados; o admin move a pessoa", async () => {
    const { chamada, enviados } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    const base = { owner: ANA, admins: new Set([ANA]), deafened: new Set<string>() };
    // Um admin silencia a minha conta: o microfone fecha e o botão não desfaz.
    chamada.definirModeracao({ ...base, muted: new Set([BIA]) }, BIA);
    assert.deepEqual([chamada.mudo, chamada.mudoPeloServidor, chamada.surdo], [true, true, false]);
    assert.equal(chamada.microfoneLocal?.getAudioTracks().every((t) => !t.enabled), true);
    chamada.alternarMudo();
    assert.equal(chamada.mudo, true, "ela não tira o silêncio do servidor");
    // Ensurdecida: também não ouve nem fala; os outros deixam de ouvi-la.
    chamada.definirModeracao({ ...base, muted: new Set(), deafened: new Set([BIA, ANA]) }, BIA);
    assert.deepEqual([chamada.mudo, chamada.surdo, chamada.silenciadoNoServidor(ANA), chamada.ensurdecidoNoServidor(ANA)], [true, true, true, true]);
    chamada.alternarSurdo();
    assert.equal(chamada.surdo, true);
    // O admin tira tudo: volta ao que ela mesma escolheu.
    chamada.definirModeracao({ ...base, muted: new Set(), deafened: new Set() }, BIA);
    assert.deepEqual([chamada.mudo, chamada.surdo], [false, false]);
    assert.equal(chamada.microfoneLocal?.getAudioTracks().every((t) => t.enabled), true);

    // Mover: o comando vai ao servidor; "call.moved" leva esta janela ao outro canal.
    assert.equal(chamada.moverPessoa(ANA, C), true);
    assert.deepEqual(enviados.at(-1), { type: "call.move", userId: ANA, channelId: C });
    const outro = "4b8c1f7e-1111-4222-8333-944455556666";
    chamada.receber({ type: "call.moved", serverId: S, channelId: outro });
    await tick();
    assert.deepEqual(enviados.at(-1), { type: "call.join", serverId: S, channelId: outro });
  });

  it("mudo e ensurdecido: avisa os outros e mostra o que os outros avisaram", async () => {
    const { chamada, enviados } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    chamada.alternarMudo();
    assert.deepEqual(enviados.at(-1), { type: "call.status", muted: true, deafened: false });
    chamada.alternarSurdo();
    assert.deepEqual(enviados.at(-1), { type: "call.status", muted: true, deafened: true });
    assert.deepEqual(chamada.estadoDe(ANA), { muted: false, deafened: false });
    chamada.receber({ type: "call.status", from: ANA, muted: true, deafened: false });
    assert.deepEqual(chamada.estadoDe(ANA), { muted: true, deafened: false });
    // Ela saiu: o aviso some.
    chamada.receber({ type: "calls.state", serverId: S, calls: [{ channelId: C, participants: [] }] });
    assert.deepEqual(chamada.estadoDe(ANA), { muted: false, deafened: false });
  });

  it("2.5b · som de um aplicativo entra na Live com a tela pedida sem som, e sai junto", async () => {
    const { chamada, telas } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await tick();
    const trilha = novaTrilha("audio");
    let solto = 0;
    const som = Promise.resolve({ trilha: trilha as never, parar: () => void solto++ });
    chamada.definirModeracao(null, BIA);
    assert.equal(await chamada.iniciarLive({ superficie: "monitor", som: true }, som), true);
    chamada.receber({ type: "call.watching", from: ANA, ids: [BIA] });
    assert.deepEqual(telas, [{ superficie: "monitor", som: false }], "o som não vem do seletor da tela");
    assert.deepEqual(chamada.liveLocal?.getAudioTracks(), [trilha]);
    assert.equal(ConexaoFalsa.todas[0].trilhas.includes(trilha), true, "o som do aplicativo vai para quem assiste");
    chamada.pararLive();
    assert.equal(solto, 1, "parar a Live solta a captura");
    chamada.sair();
    assert.equal(solto, 1);
  });

  it("2.5b · som que falha deixa a Live só com imagem; tela recusada solta a captura", async () => {
    const { chamada } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    assert.equal(
      await chamada.iniciarLive({ superficie: "window", som: true }, Promise.reject(new Error("sem-pipewire"))),
      true,
    );
    assert.equal(chamada.erroMidia, "som-live");
    assert.deepEqual(chamada.liveLocal?.getAudioTracks(), []);
    chamada.pararLive();

    let solto = 0;
    const som = Promise.resolve({ trilha: novaTrilha("audio") as never, parar: () => void solto++ });
    const fora = montar();
    assert.equal(await fora.chamada.iniciarLive({ superficie: "window", som: true }, som), false, "fora da chamada");
    await tick();
    assert.equal(solto, 1);

    // Sair no meio do pedido de tela: a captura que chegou depois é solta.
    let soltoDepois = 0;
    const lento = new Promise<{ trilha: never; parar(): void }>((r) =>
      setImmediate(() => r({ trilha: novaTrilha("audio") as never, parar: () => void soltoDepois++ })),
    );
    const pedido = chamada.iniciarLive({ superficie: "monitor", som: true }, lento);
    chamada.sair();
    assert.equal(await pedido, false);
    await lento; // A saída já terminou. A captura pode chegar depois.
    assert.equal(soltoDepois, 1);
  });

  it("volume por pessoa, fechar e focar telas, e voz mais clara no SDP", () => {
    const m = montar();
    assert.equal(m.chamada.volumeDe("a"), 1);
    m.chamada.definirVolume("a", 0.4);
    m.chamada.definirVolume("b", 7);
    assert.equal(m.chamada.volumeDe("a"), 0.4);
    assert.equal(m.chamada.volumeDe("b"), 2);

    m.chamada.assistirLive("a", true);
    m.chamada.focarTela("a-live");
    assert.equal(m.chamada.assistindoLive("a"), true);
    m.chamada.assistirLive("a", false);
    assert.equal(m.chamada.telaEmFoco, null, "parar de assistir tira do foco");
    assert.equal(m.chamada.assistindoLive("a"), false);

    const sdp = "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=sendrecv\r\n";
    const novo = vozMaisClara(sdp);
    assert.match(novo, /a=fmtp:111 minptime=10;useinbandfec=1;maxaveragebitrate=96000;usedtx=0;stereo=0\r\n/);
    assert.equal(vozMaisClara(novo), novo);
    assert.equal(vozMaisClara("m=video 9 RTP/AVP 96\r\n"), "m=video 9 RTP/AVP 96\r\n");
  });
});

function aguardarFluxo() {
  let resolve!: (fluxo: MediaStream) => void;
  const promise = new Promise<MediaStream>((r) => { resolve = r; });
  return { promise, resolve };
}

describe("privacidade das capturas", () => {
  it("trocas invertidas descartam a velha e a recusa preserva a escolha válida e o mudo", async () => {
    const { chamada, porta } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    chamada.alternarMudo();
    const lenta = aguardarFluxo();
    const a = novaTrilha("audio");
    const b = novaTrilha("audio");
    const fluxo = (t: typeof a) => ({ getTracks: () => [t], getAudioTracks: () => [t] }) as unknown as MediaStream;
    porta.microfone = async (id) => id === "A" ? lenta.promise : fluxo(b);
    const primeira = chamada.trocarMicrofone("A");
    assert.equal(await chamada.trocarMicrofone("B", "alta"), true);
    lenta.resolve(fluxo(a));
    assert.equal(await primeira, false);
    assert.ok(a.parada && !b.parada && !b.enabled);
    porta.microfone = async () => { throw new Error("recusado"); };
    assert.equal(await chamada.trocarMicrofone("C", "baixa"), false);
    assert.equal(chamada.microfoneId, "B");
    assert.equal(chamada.ruido, "alta");
    assert.equal(chamada.microfoneLocal?.getTracks()[0], b);
  });

  it("apenas quem pede recebe a Live, inclusive após renegociar ou parar", async () => {
    const { chamada } = montar();
    chamada.definirModeracao(null, S);
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    await chamada.iniciarLive({ superficie: "monitor", som: true });
    chamada.receber({ type: "call.signal", from: BIA, description: { type: "offer", sdp: "oferta" } });
    const [ana, bia] = ConexaoFalsa.todas;
    assert.deepEqual([ana.trilhas.length, bia.trilhas.length], [1, 1]);
    for (let i = 0; i < 2; i++) chamada.receber({ type: "call.watching", from: ANA, ids: [S] });
    assert.deepEqual([ana.trilhas.length, bia.trilhas.length], [3, 1]);
    chamada.receber({ type: "call.watching", from: ANA, ids: [] });
    assert.equal(ana.removidos.length, 2);
    chamada.receber({ type: "call.watching", from: BIA, ids: [BIA] });
    assert.ok(chamada.liveDisponivel(BIA));
    chamada.assistirLive(BIA, true);
    chamada.receber({ type: "call.watching", from: BIA, ids: [] });
    assert.ok(!chamada.liveDisponivel(BIA) && !chamada.assistindoLive(BIA));
    chamada.sair();
  });

  it("sair solta o áudio mesmo antes de fechar o seletor e descarta a tela tardia", async () => {
    const { chamada, porta, videos } = montar();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    const tela = aguardarFluxo();
    porta.tela = () => tela.promise;
    let parou = 0;
    const pedido = chamada.iniciarLive({ superficie: "monitor", som: true },
      Promise.resolve({ trilha: novaTrilha("audio") as never, parar: () => void parou++ }));
    await tick();
    chamada.sair();
    assert.equal(parou, 1);
    tela.resolve(fluxoDeVideo(videos.tela));
    assert.equal(await pedido, false);
    assert.ok(videos.tela.parada);
    assert.equal(parou, 1);
  });
});

it("a falha de um emissor devolve a voz anterior aos demais", async () => {
  const { chamada, porta, trilha } = montar();
  const substituicoes: unknown[][] = [];
  porta.criarConexao = () => {
    const conexao = new ConexaoFalsa();
    const adicionar = conexao.addTrack.bind(conexao);
    const indice = substituicoes.push([]) - 1;
    conexao.addTrack = (t) => ({
      ...adicionar(t),
      replaceTrack: async (nova) => {
        if (indice === 1) throw new Error("emissor indisponível");
        substituicoes[indice].push(nova);
      },
    });
    return conexao as never;
  };
  await chamada.entrar(S, C);
  chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA, BIA] });
  const nova = novaTrilha("audio");
  porta.microfone = async () => ({ getTracks: () => [nova], getAudioTracks: () => [nova] }) as never;
  assert.equal(await chamada.trocarMicrofone("novo"), false);
  assert.deepEqual(substituicoes[0], [nova, trilha]);
  assert.ok(nova.parada && !trilha.parada);
  assert.equal(chamada.microfoneId, null);
});

it("usa TURN na chamada autorizada e descarta as credenciais ao sair", async () => {
  const { chamada, porta } = montar();
  const turn = { urls: ["turn:exemplo.test"], username: "temporario", credential: "teste" };
  const servidores: RTCIceServer[][] = [];
  porta.turn = async () => turn;
  porta.criarConexao = (config) => {
    servidores.push(config.iceServers ?? []);
    return new ConexaoFalsa() as never;
  };
  for (let i = 0; i < 2; i++) {
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [ANA] });
    chamada.sair();
    porta.turn = async () => { throw new Error("sem TURN"); };
  }
  assert.ok(servidores[0].includes(turn));
  assert.equal(servidores[1].length, 1);
  assert.ok(!servidores[1].includes(turn));
});

describe("Soundboard na chamada", () => {
  const SOM = "4b8c1f7e-1111-4222-8333-944455556666";
  const catalogo = [{ id: SOM, name: "Buzina", emoji: "📯", type: "audio/ogg", size: 9, durationMs: 900, createdBy: ANA, createdAt: "2026-12-21T00:00:00.000Z" }];
  function comSons() {
    const toques: { volume: number; saida: string | null }[] = [];
    const sons: PortaSoundboard = {
      listar: async () => catalogo,
      baixar: async () => new Blob(["x"]),
      tocar: (_a, volume, saida, aoFim) => {
        toques.push({ volume, saida });
        return { parar: aoFim };
      },
    };
    return { toques, ...montar({ sons }) };
  }
  const evento = { type: "call.sound", serverId: S, channelId: C, soundId: SOM, userId: ANA } as const;

  it("avisa que entende o evento, manda o som e toca o que chega com o volume e a saída", async () => {
    const { chamada, enviados, toques, correrPrazos } = comSons();
    assert.equal(chamada.tocarSom(SOM), false, "fora da chamada não manda");
    await chamada.entrar(S, C);
    assert.deepEqual(enviados.slice(0, 3), [{ type: "call.chat.enable" }, { type: "call.sound.enable" }, { type: "call.join", serverId: S, channelId: C }]);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    assert.equal(chamada.tocarSom(SOM), true);
    assert.deepEqual(enviados.at(-1), { type: "call.sound", serverId: S, channelId: C, soundId: SOM });

    chamada.definirVolumeSons(0.5);
    chamada.definirSaida("fone");
    chamada.receber(evento);
    await tick();
    assert.deepEqual(toques, [{ volume: 0.5, saida: "fone" }]);
    assert.equal(chamada.avisosDeSom[0]?.nome, "Buzina");
    assert.equal(chamada.avisosDeSom[0]?.de, ANA);
    correrPrazos();
    assert.deepEqual(chamada.avisosDeSom, [], `o aviso some depois de ${DURACAO_AVISO_SOM_MS} ms`);
  });

  it("não toca ensurdecido, com volume zero, de outro canal ou de quem está silenciado no servidor", async () => {
    const { chamada, toques } = comSons();
    await chamada.entrar(S, C);
    chamada.receber({ type: "call.joined", serverId: S, channelId: C, participants: [] });
    chamada.alternarSurdo();
    chamada.receber(evento);
    await tick();
    chamada.alternarSurdo();
    chamada.definirVolumeSons(0);
    chamada.receber(evento);
    chamada.definirVolumeSons(1);
    chamada.receber({ ...evento, channelId: SOM });
    chamada.definirModeracao({ owner: BIA, admins: new Set(), muted: new Set([ANA]), deafened: new Set() }, BIA);
    chamada.receber(evento);
    await tick();
    assert.deepEqual(toques, []);
    chamada.definirModeracao({ owner: BIA, admins: new Set(), muted: new Set(), deafened: new Set() }, BIA);
    chamada.receber(evento);
    await tick();
    assert.equal(toques.length, 1);
  });

  it("sem a porta de sons (versão antiga do app) não manda nada novo", async () => {
    const { chamada, enviados } = montar();
    await chamada.entrar(S, C);
    assert.equal(enviados.some((c) => c.type === "call.sound.enable"), false);
    assert.equal(chamada.temSoundboard, false);
  });
});

