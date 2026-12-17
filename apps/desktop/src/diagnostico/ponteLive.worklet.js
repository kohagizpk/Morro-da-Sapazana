// 1.1e.4a · Transforma os blocos vindos do Rust (Float32Array estéreo
// intercalado, 48 kHz) na saída deste nó, ligada só à trilha da Live.
// Sem blocos, sai silêncio. Começa com 3 blocos (60 ms) de folga. Conta a
// duração de cada falta de dados, separada do silêncio vindo da fonte (17e).
const FOLGA = 3;
const MAXIMO = 25; // 500 ms: acima disso, descarta os mais antigos

class PonteLive extends AudioWorkletProcessor {
  constructor() {
    super();
    this.fila = [];
    this.pos = 0;
    this.tocando = false;
    this.faltas = 0;
    this.descartes = 0;
    this.quanta = 0;
    this.emFalta = false;
    this.faltaAtual = 0;
    this.faltaTotal = 0;
    this.maiorFalta = 0;
    this.somaFila = 0;
    this.port.onmessage = (e) => {
      if (!(e.data instanceof Float32Array)) return;
      if (this.fila.length >= MAXIMO) {
        this.fila.shift();
        this.pos = 0;
        this.descartes++;
      }
      this.fila.push(e.data);
    };
  }

  process(_entradas, saidas) {
    const [esquerdo, direito] = saidas[0];
    if (!this.tocando && this.fila.length >= FOLGA) {
      this.tocando = true;
      if (this.emFalta) {
        this.faltaTotal += this.faltaAtual;
        this.maiorFalta = Math.max(this.maiorFalta, this.faltaAtual);
        this.emFalta = false;
        this.faltaAtual = 0;
      }
    }
    for (let i = 0; i < esquerdo.length; i++) {
      const bloco = this.tocando ? this.fila[0] : undefined;
      if (bloco === undefined) {
        if (this.tocando) {
          this.tocando = false;
          this.faltas++;
          this.emFalta = true;
        }
        if (this.emFalta) this.faltaAtual++;
        esquerdo[i] = 0;
        direito[i] = 0;
        continue;
      }
      esquerdo[i] = bloco[this.pos];
      direito[i] = bloco[this.pos + 1];
      this.pos += 2;
      if (this.pos >= bloco.length) {
        this.fila.shift();
        this.pos = 0;
      }
    }
    this.somaFila += this.fila.reduce((soma, b) => soma + b.length / 2, 0) - this.pos / 2;
    if (++this.quanta % 375 === 0) {
      // ~1 s
      const ms = (amostras) => (amostras * 1000) / sampleRate;
      this.port.postMessage({
        faltas: this.faltas,
        descartes: this.descartes,
        faltaMs: ms(this.faltaTotal + this.faltaAtual),
        maiorFaltaMs: ms(Math.max(this.maiorFalta, this.faltaAtual)),
        filaMs: ms(this.somaFila / 375),
      });
      this.somaFila = 0;
    }
    return true;
  }
}

registerProcessor("ponte-live", PonteLive);
