// Corte de áudio no próprio aparelho para a Soundboard: lê o arquivo (áudio ou vídeo MP4),
// deixa escolher o trecho e gera um MP3 curto. Nada do arquivo original vai para o servidor.
import { SOM_DURACAO_MAXIMA_MS } from "@sapazana/shared";

const TAXA = 44100;
// Folga sobre os 7 s: o MP3 ganha um quadro ou dois de enchimento.
export const TRECHO_MAXIMO_S = SOM_DURACAO_MAXIMA_MS / 1000 - 0.3;
export const TRECHO_MINIMO_S = 0.1;
// Folga contra erro de arredondamento nas contas de ponto flutuante.
const E = 1e-9;

export class SemAudio extends Error {}

export async function decodificarAudio(arquivo: File): Promise<AudioBuffer> {
  return new OfflineAudioContext(1, 1, TAXA).decodeAudioData(await arquivo.arrayBuffer()).catch(() => {
    throw new SemAudio();
  });
}

/** Mantém o trecho entre 0,1 s e 6,7 s dentro do áudio; o ponto que o usuário não mexeu acompanha. */
export function ajustarTrecho(duracao: number, ini: number, fim: number, mexeu: "ini" | "fim"): [number, number] {
  let i = Math.min(Math.max(0, ini), duracao);
  let f = Math.min(Math.max(0, fim), duracao);
  if (mexeu === "ini") {
    if (f - i > TRECHO_MAXIMO_S) f = i + TRECHO_MAXIMO_S;
    if (f - i < TRECHO_MINIMO_S - E) f = Math.min(duracao, i + TRECHO_MINIMO_S);
    if (f - i < TRECHO_MINIMO_S - E) i = Math.max(0, f - TRECHO_MINIMO_S);
  } else {
    if (f - i > TRECHO_MAXIMO_S) i = f - TRECHO_MAXIMO_S;
    if (f - i < TRECHO_MINIMO_S - E) i = Math.max(0, f - TRECHO_MINIMO_S);
    if (f - i < TRECHO_MINIMO_S - E) f = Math.min(duracao, i + TRECHO_MINIMO_S);
  }
  return [i, f];
}

/** Altura (0 a 1) de cada uma das "barras" do desenho da onda. */
export function picos(canal: Float32Array, barras: number): number[] {
  const passo = Math.max(1, Math.floor(canal.length / barras));
  const saida: number[] = [];
  for (let b = 0; b < barras; b++) {
    let maior = 0;
    for (let i = b * passo; i < Math.min(canal.length, (b + 1) * passo); i++) maior = Math.max(maior, Math.abs(canal[i] ?? 0));
    saida.push(Math.min(1, maior));
  }
  return saida;
}

/** Trecho [iniS, fimS) em mono (mistura dos canais), como Int16. */
export function recortarMono(canais: Float32Array[], taxa: number, iniS: number, fimS: number): Int16Array {
  const total = canais[0]?.length ?? 0;
  const de = Math.min(total, Math.floor(iniS * taxa));
  const ate = Math.min(total, Math.round(fimS * taxa), de + Math.round(TRECHO_MAXIMO_S * taxa));
  const saida = new Int16Array(Math.max(0, ate - de));
  for (let i = de; i < ate; i++) {
    let soma = 0;
    for (const c of canais) soma += c[i] ?? 0;
    const v = Math.max(-1, Math.min(1, soma / canais.length));
    saida[i - de] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return saida;
}

export async function codificarMp3(buffer: AudioBuffer, iniS: number, fimS: number): Promise<File> {
  const amostras = recortarMono(
    Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
    buffer.sampleRate,
    iniS,
    fimS,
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
