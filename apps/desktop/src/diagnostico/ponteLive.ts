// 1.1e.4a · Ponte da trilha da Live e prova local por WebRTC.
// O Rust entrega blocos de 20 ms já aprovados pelo portão; aqui viram uma
// MediaStreamTrack. Transmissor e receptor ficam na mesma WebView, sem STUN
// nem TURN: só candidatos do próprio computador, trocados aqui dentro, então
// nada sai da máquina. Nada toca nos fones nem é gravado.
import { Channel, isTauri } from "@tauri-apps/api/core";
// Arquivo próprio, nunca embutido como data: (a CSP só aceita 'self').
import urlProcessador from "./ponteLive.worklet.js?url&no-inline";
import { Contador, estatisticasRecebidas, lerQuadro, type Ponte } from "./audioLive";

export const TAXA = 48_000;
const PRAZO_WEBRTC_MS = 10_000;

// Chamar direto no clique: o AudioContext nasce antes do primeiro await.
export async function abrirPonte(): Promise<Ponte> {
  const contexto = new AudioContext({ sampleRate: TAXA });
  void contexto.resume().catch(() => {});
  try {
    if (contexto.sampleRate !== TAXA) throw "taxa-diferente";
    await contexto.audioWorklet.addModule(urlProcessador);
  } catch (erro) {
    void contexto.close().catch(() => {});
    throw erro === "taxa-diferente" ? erro : "ponte-falhou";
  }
  const no = new AudioWorkletNode(contexto, "ponte-live", { numberOfInputs: 0, outputChannelCount: [2] });
  const destino = contexto.createMediaStreamDestination();
  no.connect(destino);
  const contador = new Contador();
  let extra = { faltas: 0, descartes: 0, faltaMs: 0, maiorFaltaMs: 0, filaMs: 0 };
  no.port.onmessage = (e: MessageEvent) => {
    extra = e.data as typeof extra;
  };
  const entregar = (dados: ArrayBuffer) => {
    const q = lerQuadro(dados);
    if (q === null) return;
    contador.registrar(q.seq, q.ms, Date.now());
    no.port.postMessage(q.amostras);
  };
  // Fora do Tauri (app Electron) não há canal: os blocos chegam por entregar().
  const canal = isTauri() ? new Channel<ArrayBuffer>(entregar) : null;
  return {
    canal,
    entregar,
    trilha: destino.stream.getAudioTracks()[0],
    metricas: () => ({ recebidos: contador.recebidos, perdidos: contador.perdidos, atrasoMs: contador.atrasoMs, ...extra }),
    fechar() {
      if (canal) canal.onmessage = () => {};
      no.disconnect();
      void contexto.close().catch(() => {});
    },
  };
}

export interface LiveLocal {
  live: MediaStream;
  voz: MediaStream | null;
  estatisticas(): Promise<{ bufferMs: number | null; perdidosRtp: number | null }>;
  fechar(): void;
}

export async function ligarLiveLocal(live: MediaStreamTrack, voz: MediaStreamTrack | null): Promise<LiveLocal> {
  const config: RTCConfiguration = { iceServers: [], bundlePolicy: "max-bundle" };
  const envia = new RTCPeerConnection(config);
  const recebe = new RTCPeerConnection(config);
  const fechar = () => {
    envia.close();
    recebe.close();
  };
  for (const [de, para] of [[envia, recebe], [recebe, envia]] as const) {
    de.onicecandidate = (e) => {
      if (e.candidate?.type === "host") void para.addIceCandidate(e.candidate).catch(() => {});
    };
  }
  const fluxoLive = new MediaStream([live]);
  envia.addTrack(live, fluxoLive);
  const fluxoVoz = voz ? new MediaStream([voz]) : null;
  if (voz && fluxoVoz) envia.addTrack(voz, fluxoVoz);
  const chegadas = new Map<string, MediaStream>();
  const esperadas = voz ? 2 : 1;
  let prazo: ReturnType<typeof setTimeout> | undefined;
  const prontas = new Promise<void>((resolver, recusar) => {
    prazo = setTimeout(() => recusar("webrtc-falhou"), PRAZO_WEBRTC_MS);
    recebe.ontrack = (e) => {
      const fluxo = e.streams[0] ?? new MediaStream([e.track]);
      chegadas.set(fluxo.id, fluxo);
      if (chegadas.size >= esperadas && recebe.connectionState !== "failed") {
        resolver();
      }
    };
    recebe.onconnectionstatechange = () => {
      if (recebe.connectionState === "failed") recusar("webrtc-falhou");
    };
  });
  async function negociar() {
    await envia.setLocalDescription();
    await recebe.setRemoteDescription(envia.localDescription!);
    await recebe.setLocalDescription();
    await envia.setRemoteDescription(recebe.localDescription!);
  }
  try {
    await Promise.all([prontas, negociar()]);
  } catch {
    fechar();
    throw "webrtc-falhou";
  } finally {
    clearTimeout(prazo);
  }
  // A Live recebida é identificada pelo fluxo de origem, nunca pela ordem.
  const recebidaLive = chegadas.get(fluxoLive.id);
  if (!recebidaLive) {
    fechar();
    throw "webrtc-falhou";
  }
  return {
    live: recebidaLive,
    voz: fluxoVoz ? chegadas.get(fluxoVoz.id) ?? null : null,
    async estatisticas() {
      const trilha = recebidaLive.getAudioTracks()[0];
      try {
        return estatisticasRecebidas(await recebe.getStats(trilha));
      } catch {
        // Os medidores locais continuam funcionando sem estatísticas RTP.
        return { bufferMs: null, perdidosRtp: null };
      }
    },
    fechar,
  };
}

export interface Medidor {
  nivel(): number;
  fechar(): void;
}

// Mede uma trilha recebida sem tocá-la. O Chromium (WebView2) só entrega o
// áudio remoto à Web Audio se um elemento de áudio o consumir: fica mudo.
export function medirFluxo(fluxo: MediaStream): Medidor {
  const elemento = new Audio();
  elemento.muted = true;
  elemento.srcObject = fluxo;
  void elemento.play().catch(() => {});
  const contexto = new AudioContext({ sampleRate: TAXA });
  void contexto.resume().catch(() => {});
  const fonte = contexto.createMediaStreamSource(fluxo);
  const analisador = contexto.createAnalyser();
  analisador.fftSize = 2048;
  fonte.connect(analisador);
  const amostras = new Float32Array(analisador.fftSize);
  return {
    nivel() {
      analisador.getFloatTimeDomainData(amostras);
      let soma = 0;
      for (const a of amostras) soma += a * a;
      return Math.sqrt(soma / amostras.length);
    },
    fechar() {
      fonte.disconnect();
      elemento.srcObject = null;
      void contexto.close().catch(() => {});
    },
  };
}
