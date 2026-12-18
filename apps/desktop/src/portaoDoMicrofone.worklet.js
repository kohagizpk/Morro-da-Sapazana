// 2.2c · Portão de ruído do microfone. Se o som fica abaixo do limiar por
// mais de "segurarS" segundos, cai a zero; volta logo que alguém fala.
// Roda na thread de áudio: janela minimizada não atrasa o portão.
const ATAQUE_S = 0.005;
const SOLTURA_S = 0.08;

class PortaoDoMicrofone extends AudioWorkletProcessor {
  constructor(opcoes) {
    super();
    this.limiar = opcoes.processorOptions.limiar;
    this.segurar = opcoes.processorOptions.segurarS * sampleRate;
    this.desdeAVoz = this.segurar;
    this.ganho = 0;
  }

  process(entradas, saidas) {
    const entrada = entradas[0];
    const saida = saidas[0];
    if (entrada.length === 0) return true;
    const n = entrada[0].length;
    let soma = 0;
    for (const canal of entrada) for (let i = 0; i < n; i += 1) soma += canal[i] * canal[i];
    const rms = Math.sqrt(soma / (n * entrada.length));
    this.desdeAVoz = rms >= this.limiar ? 0 : this.desdeAVoz + n;
    const alvo = this.desdeAVoz < this.segurar ? 1 : 0;
    const passo = 1 - Math.exp(-1 / ((alvo > this.ganho ? ATAQUE_S : SOLTURA_S) * sampleRate));
    for (let c = 0; c < saida.length; c += 1) {
      const de = entrada[Math.min(c, entrada.length - 1)];
      let ganho = this.ganho;
      for (let i = 0; i < n; i += 1) {
        ganho += (alvo - ganho) * passo;
        saida[c][i] = de[i] * ganho;
      }
      if (c === saida.length - 1) this.ganho = ganho;
    }
    return true;
  }
}

registerProcessor("portao-do-microfone", PortaoDoMicrofone);
