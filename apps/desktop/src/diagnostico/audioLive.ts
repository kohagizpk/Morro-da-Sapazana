// Ponte da trilha da Live: o app Electron (electron/audio.js) entrega blocos de
// 20 ms do som do aplicativo escolhido; aqui são lidos e contados.
// Bloco (little-endian): sequência u64, hora da captura em ms (f64) e amostras
// f32 estéreo intercaladas a 48 kHz.
// Bloco do Rust (little-endian): sequência u64, hora da chegada ao Rust em ms
// (f64) e amostras f32 estéreo intercaladas a 48 kHz.
const CABECALHO = 16;

export interface Quadro {
  seq: number;
  ms: number;
  amostras: Float32Array;
}

export function lerQuadro(dados: unknown): Quadro | null {
  if (!(dados instanceof ArrayBuffer) || dados.byteLength <= CABECALHO || (dados.byteLength - CABECALHO) % 8 !== 0) return null;
  const v = new DataView(dados);
  return { seq: Number(v.getBigUint64(0, true)), ms: v.getFloat64(8, true), amostras: new Float32Array(dados, CABECALHO) };
}

// Ausência de relatório não é uma medição de zero perdas.
export function estatisticasRecebidas(relatorio: Pick<RTCStatsReport, "forEach">) {
  let bufferMs: number | null = null;
  let perdidosRtp: number | null = null;
  relatorio.forEach((r: Record<string, unknown>) => {
    if (r.type !== "inbound-rtp") return;
    const atraso = r.jitterBufferDelay, emitidos = r.jitterBufferEmittedCount, perdidos = r.packetsLost;
    if (typeof atraso === "number" && typeof emitidos === "number" && emitidos > 0) bufferMs = (atraso / emitidos) * 1000;
    if (typeof perdidos === "number") perdidosRtp = perdidos;
  });
  return { bufferMs, perdidosRtp };
}

export interface Metricas {
  recebidos: number;
  perdidos: number;
  // Da captura até a janela, com a espera do portão (média móvel).
  atrasoMs: number;
  faltas: number;
  descartes: number;
  // Duração somada e a maior falta de dados na trilha (17e), não silêncio da fonte.
  faltaMs: number;
  maiorFaltaMs: number;
  // Som esperando na fila da trilha, em média no último segundo.
  filaMs: number;
}

export class Contador {
  recebidos = 0;
  perdidos = 0;
  atrasoMs = 0;
  #ultimo: number | null = null;

  registrar(seq: number, ms: number, agora: number): void {
    if (this.#ultimo !== null && seq > this.#ultimo + 1) this.perdidos += seq - this.#ultimo - 1;
    this.#ultimo = Math.max(this.#ultimo ?? seq, seq);
    this.recebidos++;
    const atraso = Math.max(0, agora - ms);
    this.atrasoMs = this.recebidos === 1 ? atraso : this.atrasoMs * 0.9 + atraso * 0.1;
  }
}

export interface Ponte {
  entregar(dados: ArrayBuffer): void;
  trilha: MediaStreamTrack;
  metricas(): Metricas;
  fechar(): void;
}
export type AbrirPonte = () => Promise<Ponte>;
