// 2.1 · Motor da chamada de voz, sem React. Áudio direto entre as pessoas
// (WebRTC em malha: cada uma manda o microfone para todas as outras). O
// servidor só diz quem está na chamada e repassa a descrição de conexão.
//
// - Quem entra oferece a cada um que já estava; quem estava só responde.
// - Sem candidatos picados: espera juntar os candidatos (até ESPERA_CANDIDATOS_MS)
//   e manda uma descrição completa por pessoa. Poucos comandos no socket.
// - Conexão com alguém falhou: quem ofereceu refaz do zero; o outro aceita a
//   nova oferta no lugar da antiga.
// - Caiu o tempo real: o servidor já tirou esta janela da chamada. Fecha tudo;
//   a pessoa entra de novo.
// - Sem servidor de retransmissão (TURN): algumas redes não conectam direto.
//   O par fica "falhou" e a tela avisa.
import type { DescricaoSessao, EstadoChamada } from "@sapazana/shared";
import type { EventoChamada } from "./tempoReal";

// STUN só descobre o endereço público de quem chama; não passa áudio.
export const SERVIDORES_ICE: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
export const ESPERA_CANDIDATOS_MS = 3000;
// Uma nova tentativa com quem falhou; depois fica "falhou".
export const TENTATIVAS_POR_PESSOA = 2;

type Conexao = Pick<
  RTCPeerConnection,
  | "addTrack"
  | "close"
  | "createAnswer"
  | "createOffer"
  | "setLocalDescription"
  | "setRemoteDescription"
  | "localDescription"
  | "iceGatheringState"
  | "connectionState"
  | "signalingState"
  | "addEventListener"
>;

export interface PortaChamada {
  enviar(comando: { type: "calls.get"; serverId: string } | { type: "call.join"; serverId: string; channelId: string } | { type: "call.leave" } | { type: "call.signal"; to: string; description: DescricaoSessao }): boolean;
  criarConexao(config: RTCConfiguration): Conexao;
  microfone(): Promise<MediaStream>;
  agendar(acao: () => void, ms: number): unknown;
  cancelar(id: unknown): void;
  avisar(): void;
}

export type EstadoPessoa = "conectando" | "conectado" | "falhou";
export interface Pessoa {
  estado: EstadoPessoa;
  // Áudio recebido; a tela toca num <audio autoplay>.
  audio: MediaStream | null;
}

export type ErroChamada = "microfone" | "sem-conexao" | "cheia" | "sem-acesso" | "outra-janela" | "caiu";

export type FaseChamada =
  | { fase: "fora"; erro?: ErroChamada }
  | { fase: "entrando"; serverId: string; channelId: string }
  | { fase: "dentro"; serverId: string; channelId: string };

interface Par {
  conexao: Conexao;
  // Quem ofereceu refaz a conexão se falhar.
  ofereci: boolean;
  tentativas: number;
  pessoa: Pessoa;
}

export class Chamada {
  readonly #porta: PortaChamada;
  #fase: FaseChamada = { fase: "fora" };
  #microfone: MediaStream | null = null;
  #mudo = false;
  #pares = new Map<string, Par>();
  // Quem está em cada chamada, por servidor (para a lista de canais).
  #chamadas = new Map<string, EstadoChamada[]>();
  // Muda a cada entrada e saída: respostas de uma chamada antiga são ignoradas.
  #geracao = 0;

  // Muda a cada novidade: o React compara este número para redesenhar.
  #versao = 0;

  constructor(porta: PortaChamada) {
    this.#porta = porta;
  }

  readonly versao = (): number => this.#versao;

  #avisar(): void {
    this.#versao++;
    this.#porta.avisar();
  }

  get fase(): FaseChamada {
    return this.#fase;
  }
  get mudo(): boolean {
    return this.#mudo;
  }
  // O microfone desta pessoa (só dentro da chamada), para medir quando ela fala.
  get microfoneLocal(): MediaStream | null {
    return this.#microfone;
  }
  pessoas(): ReadonlyMap<string, Pessoa> {
    return new Map([...this.#pares].map(([id, par]) => [id, par.pessoa]));
  }
  chamadasDo(serverId: string): readonly EstadoChamada[] {
    return this.#chamadas.get(serverId) ?? [];
  }

  // Pede quem está em cada chamada do servidor aberto.
  acompanhar(serverId: string): void {
    this.#porta.enviar({ type: "calls.get", serverId });
  }

  async entrar(serverId: string, channelId: string): Promise<void> {
    this.#encerrar();
    const geracao = this.#geracao;
    this.#mudar({ fase: "entrando", serverId, channelId });
    let microfone: MediaStream;
    try {
      microfone = await this.#porta.microfone();
    } catch {
      if (geracao === this.#geracao) this.#sairCom("microfone");
      return;
    }
    if (geracao !== this.#geracao) {
      for (const trilha of microfone.getTracks()) trilha.stop();
      return;
    }
    this.#microfone = microfone;
    for (const trilha of microfone.getAudioTracks()) trilha.enabled = !this.#mudo;
    if (!this.#porta.enviar({ type: "call.join", serverId, channelId })) this.#sairCom("sem-conexao");
  }

  sair(): void {
    if (this.#fase.fase === "fora") return;
    this.#porta.enviar({ type: "call.leave" });
    this.#sairCom(undefined);
  }

  alternarMudo(): void {
    this.#mudo = !this.#mudo;
    for (const trilha of this.#microfone?.getAudioTracks() ?? []) trilha.enabled = !this.#mudo;
    this.#avisar();
  }

  receber(evento: EventoChamada | { type: "reconectou" }): void {
    const fase = this.#fase;
    switch (evento.type) {
      case "reconectou":
        if (fase.fase !== "fora") this.#sairCom("caiu");
        this.#chamadas.clear();
        this.#avisar();
        return;
      case "calls.state": {
        this.#chamadas.set(evento.serverId, evento.calls);
        if (fase.fase === "dentro" && fase.serverId === evento.serverId) {
          const daqui = evento.calls.find((c) => c.channelId === fase.channelId)?.participants ?? [];
          for (const id of [...this.#pares.keys()]) {
            if (!daqui.includes(id)) this.#fechar(id);
          }
        }
        this.#avisar();
        return;
      }
      case "call.joined":
        if (fase.fase !== "entrando" || fase.serverId !== evento.serverId || fase.channelId !== evento.channelId) return;
        this.#mudar({ fase: "dentro", serverId: evento.serverId, channelId: evento.channelId });
        for (const id of evento.participants) void this.#oferecer(id, 0);
        return;
      case "call.error":
        if (fase.fase === "entrando" && fase.serverId === evento.serverId && fase.channelId === evento.channelId) {
          this.#sairCom(evento.error === "full" ? "cheia" : "sem-acesso");
        }
        return;
      case "call.left":
        if (fase.fase !== "fora") this.#sairCom(evento.reason === "elsewhere" ? "outra-janela" : evento.reason === "removed" ? "sem-acesso" : undefined);
        return;
      case "call.signal":
        if (fase.fase !== "dentro") return;
        if (evento.description.type === "offer") void this.#responder(evento.from, evento.description);
        else void this.#aceitarResposta(evento.from, evento.description);
    }
  }

  #novoPar(id: string, ofereci: boolean, tentativas: number): Par {
    this.#fechar(id);
    const conexao = this.#porta.criarConexao({ iceServers: SERVIDORES_ICE, bundlePolicy: "max-bundle" });
    const par: Par = { conexao, ofereci, tentativas, pessoa: { estado: "conectando", audio: null } };
    this.#pares.set(id, par);
    for (const trilha of this.#microfone?.getAudioTracks() ?? []) conexao.addTrack(trilha, this.#microfone as MediaStream);
    conexao.addEventListener("track", (evento) => {
      if (this.#pares.get(id) !== par) return;
      par.pessoa = { ...par.pessoa, audio: evento.streams[0] ?? new MediaStream([evento.track]) };
      this.#avisar();
    });
    conexao.addEventListener("connectionstatechange", () => {
      if (this.#pares.get(id) !== par) return;
      const estado = conexao.connectionState;
      if (estado === "connected") this.#estadoDe(par, "conectado");
      else if (estado === "failed") {
        if (par.ofereci && par.tentativas + 1 < TENTATIVAS_POR_PESSOA) void this.#oferecer(id, par.tentativas + 1);
        else this.#estadoDe(par, "falhou");
      }
    });
    this.#avisar();
    return par;
  }

  async #oferecer(id: string, tentativas: number): Promise<void> {
    const geracao = this.#geracao;
    const par = this.#novoPar(id, true, tentativas);
    try {
      await par.conexao.setLocalDescription(await par.conexao.createOffer());
      const descricao = await this.#descricaoCompleta(par.conexao);
      if (!this.#valido(geracao, id, par)) return;
      if (!this.#porta.enviar({ type: "call.signal", to: id, description: descricao })) this.#estadoDe(par, "falhou");
    } catch {
      if (this.#valido(geracao, id, par)) this.#estadoDe(par, "falhou");
    }
  }

  async #responder(id: string, oferta: DescricaoSessao): Promise<void> {
    const geracao = this.#geracao;
    // Uma oferta nova de alguém substitui a conexão anterior com essa pessoa.
    const par = this.#novoPar(id, false, 0);
    try {
      await par.conexao.setRemoteDescription(oferta);
      await par.conexao.setLocalDescription(await par.conexao.createAnswer());
      const descricao = await this.#descricaoCompleta(par.conexao);
      if (!this.#valido(geracao, id, par)) return;
      if (!this.#porta.enviar({ type: "call.signal", to: id, description: descricao })) this.#estadoDe(par, "falhou");
    } catch {
      if (this.#valido(geracao, id, par)) this.#estadoDe(par, "falhou");
    }
  }

  async #aceitarResposta(id: string, resposta: DescricaoSessao): Promise<void> {
    const par = this.#pares.get(id);
    if (par === undefined || !par.ofereci || par.conexao.signalingState !== "have-local-offer") return;
    try {
      await par.conexao.setRemoteDescription(resposta);
    } catch {
      if (this.#pares.get(id) === par) this.#estadoDe(par, "falhou");
    }
  }

  // Espera os candidatos (ou o prazo) e devolve a descrição com todos eles.
  #descricaoCompleta(conexao: Conexao): Promise<DescricaoSessao> {
    return new Promise((resolver, recusar) => {
      let prazo: unknown = null;
      const pronto = () => {
        if (prazo !== null) this.#porta.cancelar(prazo);
        prazo = null;
        const local = conexao.localDescription;
        if (local === null || (local.type !== "offer" && local.type !== "answer")) recusar(new Error("sem descrição"));
        else resolver({ type: local.type, sdp: local.sdp });
      };
      if (conexao.iceGatheringState === "complete") {
        pronto();
        return;
      }
      prazo = this.#porta.agendar(pronto, ESPERA_CANDIDATOS_MS);
      conexao.addEventListener("icegatheringstatechange", () => {
        if (conexao.iceGatheringState === "complete" && prazo !== null) pronto();
      });
    });
  }

  #valido(geracao: number, id: string, par: Par): boolean {
    return geracao === this.#geracao && this.#pares.get(id) === par;
  }

  #estadoDe(par: Par, estado: EstadoPessoa): void {
    par.pessoa = { ...par.pessoa, estado };
    this.#avisar();
  }

  #fechar(id: string): void {
    const par = this.#pares.get(id);
    if (par === undefined) return;
    this.#pares.delete(id);
    par.conexao.close();
  }

  // Solta microfone e conexões, sem avisar o servidor.
  #encerrar(): void {
    this.#geracao++;
    for (const id of [...this.#pares.keys()]) this.#fechar(id);
    for (const trilha of this.#microfone?.getTracks() ?? []) trilha.stop();
    this.#microfone = null;
  }

  #sairCom(erro: ErroChamada | undefined): void {
    this.#encerrar();
    this.#mudar(erro === undefined ? { fase: "fora" } : { fase: "fora", erro });
  }

  #mudar(fase: FaseChamada): void {
    this.#fase = fase;
    this.#avisar();
  }
}
