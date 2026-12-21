// Ponte da trilha da Live: os blocos de 20 ms do som do aplicativo viram uma
// MediaStreamTrack. Nada toca nos fones nem é gravado.
// Arquivo próprio, nunca embutido como data: (a CSP só aceita 'self').
import urlProcessador from "./ponteLive.worklet.js?url&no-inline";
import { Contador, lerQuadro, type Ponte } from "./audioLive";

export const TAXA = 48_000;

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
  return {
    entregar,
    trilha: destino.stream.getAudioTracks()[0],
    metricas: () => ({ recebidos: contador.recebidos, perdidos: contador.perdidos, atrasoMs: contador.atrasoMs, ...extra }),
    fechar() {
      no.disconnect();
      void contexto.close().catch(() => {});
    },
  };
}
