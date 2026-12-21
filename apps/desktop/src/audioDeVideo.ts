// Tira o áudio de um vídeo (MP4) no próprio aparelho e devolve um MP3 curto para a Soundboard.
// Nada do vídeo vai para o servidor: ele só recebe o MP3 pronto.
import { SOM_DURACAO_MAXIMA_MS } from "@sapazana/shared";

const TAXA = 44100;
// Folga sobre os 7 s: o MP3 ganha um quadro ou dois de enchimento.
const RECORTE_S = SOM_DURACAO_MAXIMA_MS / 1000 - 0.3;

export class VideoSemAudio extends Error {}
export class InicioDepoisDoFim extends Error {}

/** Recorte mono em Int16 de [inicio, inicio + RECORTE_S) das amostras já decodificadas. */
export function recortarMono(canais: Float32Array[], taxa: number, inicioS: number): Int16Array {
  const de = Math.floor(inicioS * taxa);
  const total = canais[0]?.length ?? 0;
  if (de >= total) throw new InicioDepoisDoFim();
  const ate = Math.min(total, de + Math.round(RECORTE_S * taxa));
  const saida = new Int16Array(ate - de);
  for (let i = de; i < ate; i++) {
    let soma = 0;
    for (const c of canais) soma += c[i] ?? 0;
    const v = Math.max(-1, Math.min(1, soma / canais.length));
    saida[i - de] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return saida;
}

export async function extrairSomDoVideo(video: File, inicioS: number): Promise<File> {
  const buffer = await new OfflineAudioContext(1, 1, TAXA).decodeAudioData(await video.arrayBuffer()).catch(() => {
    throw new VideoSemAudio();
  });
  const amostras = recortarMono(
    Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
    buffer.sampleRate,
    inicioS,
  );
  // Só carrega o codificador quando alguém usa este caminho.
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const codificador = new Mp3Encoder(1, buffer.sampleRate, 96);
  const partes: Uint8Array[] = [];
  for (let i = 0; i < amostras.length; i += 1152) {
    const p = codificador.encodeBuffer(amostras.subarray(i, i + 1152));
    if (p.length > 0) partes.push(p);
  }
  partes.push(codificador.flush());
  return new File(partes as BlobPart[], "som.mp3", { type: "audio/mpeg" });
}
