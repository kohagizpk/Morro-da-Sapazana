// 2.2c · Níveis de redução de ruído além do que o navegador faz.
// Baixa: só a supressão do navegador. Média e Alta: corta graves (zumbido,
// mesa, ventilador) e passa por um portão que silencia entre as falas.
// Carregado sob demanda (import dinâmico): os testes em Node não o abrem.
import type { NivelRuido } from "./chamada.ts";
// Arquivo próprio, nunca embutido como data: (a CSP só aceita 'self').
import urlPortao from "./portaoDoMicrofone.worklet.js?url&no-inline";

// shortcut: limiares escolhidos sem medir microfones reais; ajustar com relatos de uso.
const AJUSTE = {
  media: { corteHz: 80, limiarDb: -55, segurarS: 0.4 },
  alta: { corteHz: 120, limiarDb: -45, segurarS: 0.3 },
} as const;

export async function filtrarMicrofone(fluxo: MediaStream, nivel: NivelRuido): Promise<MediaStream> {
  if (nivel !== "media" && nivel !== "alta") return fluxo;
  const ajuste = AJUSTE[nivel];
  const contexto = new AudioContext();
  try {
    void contexto.resume().catch(() => {});
    await contexto.audioWorklet.addModule(urlPortao);
  } catch {
    // Sem AudioWorklet: segue só com a supressão do navegador.
    void contexto.close().catch(() => {});
    return fluxo;
  }
  const [original] = fluxo.getAudioTracks();
  const graves = new BiquadFilterNode(contexto, { type: "highpass", frequency: ajuste.corteHz });
  const portao = new AudioWorkletNode(contexto, "portao-do-microfone", {
    processorOptions: { limiar: 10 ** (ajuste.limiarDb / 20), segurarS: ajuste.segurarS },
  });
  const destino = contexto.createMediaStreamDestination();
  contexto.createMediaStreamSource(fluxo).connect(graves).connect(portao).connect(destino);
  const [filtrada] = destino.stream.getAudioTracks();
  // Parar a trilha filtrada solta também o microfone e o contexto.
  const pararFiltrada = filtrada.stop.bind(filtrada);
  filtrada.stop = () => {
    pararFiltrada();
    original.stop();
    void contexto.close().catch(() => {});
  };
  // Microfone desligado da máquina: quem vigia a trilha filtrada fica sabendo.
  original.addEventListener("ended", () => {
    filtrada.stop();
    filtrada.dispatchEvent(new Event("ended"));
  });
  return destino.stream;
}
