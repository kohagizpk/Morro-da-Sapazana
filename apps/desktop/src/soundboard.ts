// Soundboard no app: baixa o som (uma vez só, guardado na memória), respeita o
// volume próprio e o "ensurdecido", e limita quantos tocam ao mesmo tempo.
// Não depende do React nem da rede: quem cria entrega as portas (baixar e tocar).
import type { SomDoServidor } from "@sapazana/shared";

export interface Tocando {
  parar(): void;
}

export interface PortaSoundboard {
  listar(serverId: string): Promise<SomDoServidor[] | null>;
  baixar(serverId: string, soundId: string): Promise<Blob | null>;
  // saida: o dispositivo de som escolhido (null: o padrão). aoFim roda quando o som acaba ou é parado.
  tocar(arquivo: Blob, volume: number, saida: string | null, aoFim: () => void): Tocando;
}

export interface AvisoDeSom {
  de: string;
  nome: string;
  emoji: string | null;
  quando: number;
}

// Toques ao mesmo tempo (o mais antigo para quando chega mais um) e tamanho do guardado.
export const TOQUES_AO_MESMO_TEMPO = 2;
export const SONS_GUARDADOS = 12;

export class Soundboard {
  readonly #porta: PortaSoundboard;
  #volume: number;
  readonly #saida: () => string | null;
  // Em ordem de uso: o primeiro é o menos usado.
  readonly #guardados = new Map<string, Blob>();
  readonly #baixando = new Map<string, Promise<Blob | null>>();
  readonly #catalogo = new Map<string, SomDoServidor>();
  readonly #tocando: Tocando[] = [];

  constructor(porta: PortaSoundboard, volume = 1, saida: () => string | null = () => null) {
    this.#porta = porta;
    this.#saida = saida;
    this.#volume = Soundboard.#limitar(volume);
  }

  static #limitar(v: number): number {
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  }

  get volume(): number {
    return this.#volume;
  }
  // 0 silencia: nada é baixado nem tocado. Quem já toca é parado.
  definirVolume(v: number): void {
    this.#volume = Soundboard.#limitar(v);
    if (this.#volume === 0) this.pararTudo();
  }
  get tocandoAgora(): number {
    return this.#tocando.length;
  }
  conhecer(sons: readonly SomDoServidor[]): void {
    for (const som of sons) this.#catalogo.set(som.id, som);
  }
  esquecer(soundId: string): void {
    this.#catalogo.delete(soundId);
    this.#guardados.delete(soundId);
  }
  pararTudo(): void {
    for (const t of this.#tocando.splice(0)) t.parar();
  }
  // Ao sair da chamada: para o que toca e solta os arquivos.
  limpar(): void {
    this.pararTudo();
    this.#guardados.clear();
    this.#catalogo.clear();
  }

  async #arquivo(serverId: string, soundId: string): Promise<Blob | null> {
    const guardado = this.#guardados.get(soundId);
    if (guardado) {
      this.#guardados.delete(soundId);
      this.#guardados.set(soundId, guardado); // usado agora: vai para o fim
      return guardado;
    }
    let pedido = this.#baixando.get(soundId);
    if (!pedido) {
      pedido = this.#porta.baixar(serverId, soundId).catch(() => null);
      this.#baixando.set(soundId, pedido);
      void pedido.then((arquivo) => {
        this.#baixando.delete(soundId);
        if (!arquivo) return;
        this.#guardados.set(soundId, arquivo);
        for (const velho of [...this.#guardados.keys()].slice(0, Math.max(0, this.#guardados.size - SONS_GUARDADOS))) this.#guardados.delete(velho);
      });
    }
    return pedido;
  }

  // Um "call.sound" recebido. Devolve o aviso para a tela, ou null se não vai tocar
  // (volume zero, ensurdecido ou som que o servidor não tem mais).
  async receber(serverId: string, soundId: string, de: string, surdo: boolean): Promise<AvisoDeSom | null> {
    if (surdo || this.#volume === 0) return null;
    let som = this.#catalogo.get(soundId);
    if (!som) {
      this.conhecer((await this.#porta.listar(serverId).catch(() => null)) ?? []);
      som = this.#catalogo.get(soundId);
    }
    if (!som) return null;
    const arquivo = await this.#arquivo(serverId, soundId);
    // Passou tempo baixando: confere de novo o volume.
    if (!arquivo || this.#volume === 0) return null;
    if (this.#tocando.length >= TOQUES_AO_MESMO_TEMPO) this.#tocando.shift()?.parar();
    const toque: Tocando = this.#porta.tocar(arquivo, this.#volume, this.#saida(), () => {
      const i = this.#tocando.indexOf(toque);
      if (i >= 0) this.#tocando.splice(i, 1);
    });
    this.#tocando.push(toque);
    return { de, nome: som.name, emoji: som.emoji, quando: Date.now() };
  }
}

// Toca o arquivo num <audio> solto, na saída escolhida. Só no navegador (fora dos testes).
export function tocarArquivoDeSom(arquivo: Blob, volume: number, saida: string | null, aoFim: () => void): Tocando {
  const url = URL.createObjectURL(arquivo);
  const audio = new Audio(url) as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  audio.volume = volume;
  let acabou = false;
  const acabar = () => {
    if (acabou) return;
    acabou = true;
    audio.removeAttribute("src");
    URL.revokeObjectURL(url);
    aoFim();
  };
  audio.addEventListener("ended", acabar);
  audio.addEventListener("error", acabar);
  void (async () => {
    // Sem suporte a escolher a saída (ou saída que sumiu), toca no padrão.
    if (saida !== null) await audio.setSinkId?.(saida).catch(() => {});
    await audio.play().catch(acabar);
  })();
  return { parar: () => { audio.pause(); acabar(); } };
}
