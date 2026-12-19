// 1.1e.2 e 1.1e.3 · Áudio candidato da Live no diagnóstico (desenvolvimento
// no Linux, ZIP de teste no Windows). O Rust (diagnostico_audio.rs no Linux,
// diagnostico_audio_windows.rs no Windows) lista e mede; aqui só chegam a
// posição na lista, o nome do aplicativo e níveis agregados. Nunca áudio ou ids.
import type { Relogio } from "./midia";

// Mesma regra de codigoSeguro (midia.ts): só códigos, nunca texto livre.
const codigoSeguro = (t: unknown): string => (typeof t === "string" && /^[a-z][a-z-]{0,29}$/.test(t) ? t : "erro");
const RELOGIO: Relogio = {
  agendar: (acao, ms) => setTimeout(acao, ms),
  cancelar: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export type Chamar = (comando: string, argumentos?: Record<string, unknown>) => Promise<unknown>;

// ── 1.1e.4a · Ponte da trilha da Live ──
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
  // Da chegada ao Rust até a WebView, com a espera do portão (média móvel).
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
  // Os mesmos blocos do canal, entregues à mão (app Electron, sem Channel do Tauri).
  entregar?(dados: ArrayBuffer): void;
  // Canal do Tauri entregue ao Rust junto com o pedido.
  canal: unknown;
  trilha: MediaStreamTrack;
  metricas(): Metricas;
  fechar(): void;
}
export type AbrirPonte = () => Promise<Ponte>;

export interface OpcaoAudio {
  opcao: number;
  nome: string;
  recusa: string | null;
}

export type FaseAudio = "parado" | "listando" | "escolhendo" | "confirmando" | "iniciando" | "ativa";
export type FaseSom = "parado" | "avisando" | "tocando";

export interface EstadoAudio {
  fase: FaseAudio;
  opcoes: OpcaoAudio[];
  escolhida: number | null;
  rms: number;
  pico: number;
  // Código do último aviso (fonte perdida, recusa, erro).
  aviso: string | null;
  som: FaseSom;
  // Só ao enviar pela Live local (1.1e.4a).
  ponte: Ponte | null;
}

export const INTERVALO_LEITURA_MS = 200;
export const DURACAO_SOM_MS = 2_000;
export const FREQUENCIA_SOM = 880;
export const VOLUME_SOM = 0.05;

export const TEXTOS_AVISO: Record<string, string> = {
  "processo-desconhecido": "Não dá para saber qual programa toca este som. Recusado por segurança.",
  "mistura-do-sistema": "Parece uma mistura ou um desvio do sistema, não um aplicativo. Recusado.",
  "sem-portas": "Este fluxo não tem saída de áudio agora. Recusado.",
  "webview-alheia": "Som de uma WebView2 de outro aplicativo. Não dá para saber de quem é. Recusado.",
  "inclui-o-sapazana": "Este programa abriu o Sapazana. Medi-lo incluiria o som de teste. Recusado.",
  "sem-suporte": "Este Windows não ofereceu a captura de som por aplicativo. A Microsoft indica o build 20348 ou mais novo (veja no winver).",
  "sem-com": "O Windows não liberou o serviço de áudio para o diagnóstico.",
  "sem-sessoes": "O Windows não informou os aplicativos com som.",
  "sem-processos": "O Windows não informou a lista de programas.",
  "fonte-sumiu": "O aplicativo fechou o som. A medição parou e nada foi trocado.",
  "fonte-mudou": "O fluxo mudou de dono ou de nome. A medição parou por segurança.",
  "ligacao-estranha": "Outro som foi ligado à medição. Ela parou para não misturar.",
  "sem-ligacao": "A ligação com o aplicativo foi desfeita. A medição parou.",
  "parada-incerta": "Não foi possível confirmar o fim da medição. Feche o Sapazana para garantir que ela parou.",
  "captura-sumiu": "A captura do diagnóstico fechou. A medição parou.",
  "captura-nao-abriu": "A captura do diagnóstico não abriu a tempo.",
  "ligacao-falhou": "Não foi possível ligar o aplicativo à medição.",
  canais: "O formato de canais deste fluxo não é suportado no diagnóstico.",
  "ponte-fechou": "A trilha da Live fechou na tela. O envio parou.",
  "ponte-falhou": "Esta WebView não conseguiu montar a trilha da Live.",
  "taxa-diferente": "Esta WebView não aceitou áudio a 48 kHz. O envio não começou.",
  "monitor-sumiu": "A vigia das ligações do PipeWire fechou. O envio parou por segurança.",
  "monitor-atrasado": "A vigia das ligações do PipeWire atrasou mais de 2 segundos. O envio parou por segurança.",
  "monitor-invalido": "A vigia das ligações do PipeWire mostrou um evento ilegível. O envio parou por segurança.",
  "webrtc-falhou": "A ligação WebRTC local não abriu em 10 segundos.",
  "microfone-recusado": "O microfone não foi liberado. Desmarque a opção para ligar a Live local sem a trilha de voz.",
  "sem-pipewire": "O PipeWire não respondeu. Confira se o pw-dump funciona no terminal.",
  "opcao-invalida": "A lista mudou. Liste de novo.",
  "origem-invalida": "Pedido recusado: fora da janela do diagnóstico.",
  indisponivel: "Disponível só no Linux (npm run dev:desktop) e no ZIP de teste do Windows.",
  erro: "Falha inesperada no diagnóstico.",
};

export function textoAviso(codigo: string): string {
  return TEXTOS_AVISO[codigo] ?? TEXTOS_AVISO.erro;
}

function codigoDoErro(erro: unknown): string {
  if (typeof erro === "string" && /^Command [a-z_]+ not found$/.test(erro)) return "indisponivel";
  return codigoSeguro(erro);
}

// Valida o que vem do Rust: nada de campos extras, nomes curtos e sem controle.
export function lerOpcoes(resposta: unknown): OpcaoAudio[] {
  if (!Array.isArray(resposta)) return [];
  return resposta.slice(0, 64).flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { opcao, nome, recusa } = item as Record<string, unknown>;
    if (!Number.isInteger(opcao) || typeof nome !== "string") return [];
    return [{
      opcao: opcao as number,
      nome: nome.replace(/\p{Cc}/gu, "").slice(0, 48) || "Aplicativo sem nome",
      recusa: recusa === null || recusa === undefined ? null : codigoSeguro(recusa),
    }];
  });
}

function numero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

// Som de teste no próprio Sapazana (representa a voz recebida).
export interface Tom {
  parar(): void;
}
export type TocarTom = (frequencia: number, volume: number) => Tom;

export class AudioLive {
  readonly #chamar: Chamar;
  readonly #relogio: Relogio;
  readonly #tocar: TocarTom;
  readonly #abrirPonte: AbrirPonte;
  readonly #ouvintes = new Set<() => void>();
  #estado: EstadoAudio = { fase: "parado", opcoes: [], escolhida: null, rms: 0, pico: 0, aviso: null, som: "parado", ponte: null };
  #leitura: unknown = null;
  #fimSom: unknown = null;
  #tom: Tom | null = null;
  // Respostas atrasadas de uma tentativa antiga são ignoradas.
  #geracao = 0;

  constructor(chamar: Chamar, tocar: TocarTom, relogio: Relogio = RELOGIO, abrirPonte: AbrirPonte = () => Promise.reject("indisponivel")) {
    this.#chamar = chamar;
    this.#abrirPonte = abrirPonte;
    this.#tocar = tocar;
    this.#relogio = relogio;
  }

  readonly estado = (): EstadoAudio => this.#estado;
  readonly assinar = (ouvinte: () => void): (() => void) => {
    this.#ouvintes.add(ouvinte);
    return () => this.#ouvintes.delete(ouvinte);
  };

  #mudar(parte: Partial<EstadoAudio>) {
    // Sair da medição sempre fecha a trilha da Live.
    if (parte.fase !== undefined && parte.fase !== "ativa" && parte.fase !== "iniciando" && this.#estado.ponte !== null) {
      this.#estado.ponte.fechar();
      parte = { ...parte, ponte: null };
    }
    this.#estado = { ...this.#estado, ...parte };
    for (const ouvinte of this.#ouvintes) ouvinte();
  }

  async listar(): Promise<void> {
    if (this.#estado.fase !== "parado" && this.#estado.fase !== "escolhendo") return;
    const geracao = ++this.#geracao;
    this.#mudar({ fase: "listando", aviso: null, escolhida: null });
    try {
      const opcoes = lerOpcoes(await this.#chamar("audio_live_listar"));
      if (geracao === this.#geracao) this.#mudar({ fase: "escolhendo", opcoes });
    } catch (erro) {
      if (geracao === this.#geracao) this.#mudar({ fase: "parado", opcoes: [], aviso: codigoDoErro(erro) });
    }
  }

  escolher(opcao: number): void {
    if (this.#estado.fase !== "escolhendo") return;
    const item = this.#estado.opcoes.find((o) => o.opcao === opcao);
    if (item === undefined || item.recusa !== null) return;
    this.#mudar({ escolhida: opcao });
  }

  // Primeiro clique: só pede a confirmação. Nada é medido ainda.
  pedirConfirmacao(): void {
    if (this.#estado.fase === "escolhendo" && this.#estado.escolhida !== null) this.#mudar({ fase: "confirmando" });
  }

  cancelar(): void {
    if (this.#estado.fase === "confirmando") this.#mudar({ fase: "escolhendo" });
  }

  // `enviar`: além de medir, leva o som à trilha da Live local (1.1e.4a).
  // Chamar direto no clique: a ponte cria o AudioContext antes de esperar.
  async confirmar(enviar = false): Promise<void> {
    const { fase, escolhida } = this.#estado;
    if (fase !== "confirmando" || escolhida === null) return;
    const geracao = ++this.#geracao;
    const abrindo = enviar ? this.#abrirPonte() : null;
    this.#mudar({ fase: "iniciando", aviso: null });
    try {
      const ponte = abrindo && (await abrindo);
      if (geracao !== this.#geracao) {
        ponte?.fechar();
        return;
      }
      this.#mudar({ ponte });
      if (ponte) await this.#chamar("audio_live_transmitir", { opcao: escolhida, canal: ponte.canal });
      else await this.#chamar("audio_live_iniciar", { opcao: escolhida });
    } catch (erro) {
      // Com outra geração, parar() já fechou a ponte guardada no estado.
      if (geracao === this.#geracao) this.#mudar({ fase: "parado", opcoes: [], escolhida: null, aviso: codigoDoErro(erro) });
      return;
    }
    if (geracao !== this.#geracao) {
      // Voltou ou parou enquanto o Rust iniciava: o parar pode ter chegado antes.
      void this.#chamar("audio_live_parar").catch(() => {});
      return;
    }
    this.#mudar({ fase: "ativa" });
    this.#agendarLeitura(geracao);
  }

  #agendarLeitura(geracao: number) {
    this.#leitura = this.#relogio.agendar(() => void this.#ler(geracao), INTERVALO_LEITURA_MS);
  }

  async #ler(geracao: number) {
    let resposta: unknown;
    try {
      resposta = await this.#chamar("audio_live_estado");
    } catch (erro) {
      resposta = { ativa: false, motivo: codigoDoErro(erro) };
    }
    if (geracao !== this.#geracao || this.#estado.fase !== "ativa") return;
    const r = (typeof resposta === "object" && resposta !== null ? resposta : {}) as Record<string, unknown>;
    if (r.ativa !== true) {
      // A fonte sumiu ou mudou: para e avisa. Nunca escolhe outra sozinho.
      // Uma consulta rejeitada ou inválida não garante que o Rust parou.
      let aviso = codigoSeguro(r.motivo ?? "captura-sumiu");
      try {
        await this.#chamar("audio_live_parar");
      } catch {
        aviso = "parada-incerta";
      }
      if (geracao !== this.#geracao) return;
      this.#mudar({ fase: "parado", opcoes: [], escolhida: null, rms: 0, pico: 0, aviso });
      return;
    }
    this.#mudar({ rms: numero(r.rms), pico: numero(r.pico) });
    this.#agendarLeitura(geracao);
  }

  parar(): void {
    this.#geracao++;
    if (this.#leitura !== null) this.#relogio.cancelar(this.#leitura);
    this.#leitura = null;
    const tinha = this.#estado.fase === "ativa" || this.#estado.fase === "iniciando";
    if (tinha) void this.#chamar("audio_live_parar").catch(() => {});
    this.#mudar({ fase: "parado", opcoes: [], escolhida: null, rms: 0, pico: 0 });
  }

  // ── Som de teste ──
  avisarSom(): void {
    if (this.#estado.som === "parado") this.#mudar({ som: "avisando" });
  }

  tocarSom(): void {
    if (this.#estado.som !== "avisando") return;
    this.#tom = this.#tocar(FREQUENCIA_SOM, VOLUME_SOM);
    this.#fimSom = this.#relogio.agendar(() => this.pararSom(), DURACAO_SOM_MS);
    this.#mudar({ som: "tocando" });
  }

  pararSom(): void {
    if (this.#fimSom !== null) this.#relogio.cancelar(this.#fimSom);
    this.#fimSom = null;
    this.#tom?.parar();
    this.#tom = null;
    if (this.#estado.som !== "parado") this.#mudar({ som: "parado" });
  }

  // Voltar, fechar a tela ou recarregar.
  destruir(): void {
    this.pararSom();
    this.parar();
    this.#chamar("audio_live_parar").catch(() => {});
  }
}

// Bipe baixo pela WebView. O som sai pelo processo da WebView, filho do
// Sapazana, que o Rust exclui da lista de fontes.
export function tocarComWebAudio(frequencia: number, volume: number): Tom {
  const contexto = new AudioContext();
  const ganho = contexto.createGain();
  ganho.gain.setValueAtTime(0, contexto.currentTime);
  ganho.gain.linearRampToValueAtTime(volume, contexto.currentTime + 0.05);
  const oscilador = contexto.createOscillator();
  oscilador.frequency.value = frequencia;
  oscilador.connect(ganho).connect(contexto.destination);
  oscilador.start();
  return {
    parar() {
      try {
        oscilador.stop();
      } catch {
        // já parado
      }
      void contexto.close();
    },
  };
}
