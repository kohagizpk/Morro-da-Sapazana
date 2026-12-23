// 2.1 · Motor da chamada de voz, sem React. Áudio direto entre as pessoas
// (WebRTC em malha: cada uma manda o microfone para todas as outras). O
// servidor só diz quem está na chamada e repassa a descrição de conexão.
//
// - Quem entra oferece a cada um que já estava; quem estava só responde.
// - Sem candidatos picados: espera juntar os candidatos (até ESPERA_CANDIDATOS_MS)
//   e manda uma descrição completa por pessoa. Poucos comandos no socket.
// - Conexão com alguém falhou: quem ofereceu refaz do zero; o outro aceita a
//   nova oferta no lugar da antiga.
// - Caiu o tempo real: o servidor já tirou esta janela da chamada. Quando ele
//   volta, a janela entra de novo sozinha no mesmo canal. Se o computador
//   dormiu no meio, não volta sozinha.
// - TURN opcional por chamada quando a conexão direta não funciona.
//   O par fica "falhou" e a tela avisa.
import { type DescricaoSessao, type EstadoChamada, type MidiaJuntos, POSICAO_JUNTOS_MAXIMA, SDP_MAXIMO_CARACTERES, type SomDoServidor } from "@sapazana/shared";
import type { Moderacao } from "./api";
import type { EventoChamada } from "./tempoReal";
import { type AvisoDeSom, Soundboard, type PortaSoundboard } from "./soundboard.ts";

// STUN só descobre o endereço público de quem chama; não passa áudio.
export const SERVIDORES_ICE: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
export const ESPERA_CANDIDATOS_MS = 3000;
// Uma nova tentativa com quem falhou; depois fica "falhou".
export // Sem dar sinal por este tempo, o computador dormiu (o vigia roda a cada 15 s).
const SONO_MS = 2 * 60_000;
const VIGIA_SONO_MS = 15_000;
const TENTATIVAS_POR_PESSOA = 2;
// Quanto tempo o aviso "fulano tocou tal som" fica na tela.
export const DURACAO_AVISO_SOM_MS = 4000;

type Conexao = Pick<
  RTCPeerConnection,
  | "addTrack"
  | "removeTrack"
  | "getTransceivers"
  | "remoteDescription"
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
  enviar(
    comando:
      | { type: "calls.get"; serverId: string }
      | { type: "call.join"; serverId: string; channelId: string }
      | { type: "call.leave" }
      | { type: "call.signal"; to: string; description: DescricaoSessao }
      | { type: "call.chat"; text: string }
      | { type: "call.chat.enable" }
      | { type: "call.sound.enable" }
      | { type: "call.sound"; serverId: string; channelId: string; soundId: string }
      | { type: "call.together"; media: MidiaJuntos | null; playing: boolean; position: number }
      | { type: "call.watching"; ids: string[] }
      | { type: "call.move"; userId: string; channelId: string }
      | { type: "call.status"; muted: boolean; deafened: boolean }
      | { type: "call.topic"; text: string }
      | { type: "call.info.enable" },
  ): boolean;
  // Soundboard (opcional): baixar, listar e tocar os sons do servidor.
  sons?: PortaSoundboard;
  turn?(serverId: string, channelId: string): Promise<RTCIceServer | null>;
  criarConexao(config: RTCConfiguration): Conexao;
  // false: este navegador ou WebView não tem WebRTC (ex.: WebKitGTK do Ubuntu no AppImage).
  temWebrtc?(): boolean;
  // true: a Live deste aparelho (vídeo de canvas no app Linux) só passa em H264.
  liveEmH264?(): boolean;
  // false: a captura de tela abriu mas não entrega imagem (só no app Linux).
  imagemChega?(fluxo: MediaStream): Promise<boolean>;
  // id: o microfone escolhido (null: o padrão do sistema). ruido: nível de redução de ruído.
  microfone(id: string | null, ruido: NivelRuido): Promise<MediaStream>;
  camera(): Promise<MediaStream>;
  // Tela inteira ("monitor") ou só uma janela ("window"), com ou sem o som.
  tela(opcoes: OpcoesLive): Promise<MediaStream>;
  agendar(acao: () => void, ms: number): unknown;
  cancelar(id: unknown): void;
  avisar(): void;
}

export const ALTURAS_DA_LIVE = [480, 720, 1080, 1440] as const;
export const FPS_DA_LIVE = [30, 60] as const;
export type AlturaDaLive = (typeof ALTURAS_DA_LIVE)[number];
export type FpsDaLive = (typeof FPS_DA_LIVE)[number];

export interface OpcoesLive {
  superficie: "monitor" | "window";
  som: boolean;
  // Qualidade da imagem (altura em pixels) e quadros por segundo; sem isso, a tela como ela é, a 30.
  altura?: AlturaDaLive;
  fps?: FpsDaLive;
}

// Taxa máxima de envio por qualidade (bits/s): sem teto o navegador escolhe baixo demais para texto e jogos.
const MBPS_A_30: Record<AlturaDaLive, number> = { 480: 1, 720: 2.5, 1080: 4.5, 1440: 7 };
export const bitrateDaLive = (altura: AlturaDaLive, fps: FpsDaLive): number => Math.round(MBPS_A_30[altura] * (fps === 60 ? 1.5 : 1) * 1_000_000);

// 2.2c · desligada: sem supressão. baixa: a do navegador. media/alta: mais
// corte de graves e portão entre as falas (filtroDoMicrofone.ts).
export const NIVEIS_RUIDO = ["desligada", "baixa", "media", "alta"] as const;
export type NivelRuido = (typeof NIVEIS_RUIDO)[number];

// 2.7 · Juntos: o que a chamada toca junta. de: quem mexeu por último (null:
// esta janela). posicao (s) valia no instante "em" (Date.now()).
export interface EstadoJuntos {
  de: string | null;
  midia: MidiaJuntos;
  tocando: boolean;
  posicao: number;
  em: number;
  // Quem colocou (null: esta janela; undefined: servidor antigo, não diz).
  dono?: string | null;
}

const chaveMidia = (m: MidiaJuntos) => (m.tipo === "youtube" ? `yt:${m.id}` : `sc:${m.caminho}`);
const mesmaMidia = (a: MidiaJuntos, b: MidiaJuntos) => chaveMidia(a) === chaveMidia(b);

// 2.3 · Chat da chamada: só existe enquanto a pessoa está nela.
export interface MensagemDaChamada {
  de: string;
  texto: string;
  em: string;
}
export const CHAT_GUARDADO = 200;

export type EstadoPessoa = "conectando" | "conectado" | "falhou";
export interface Pessoa {
  estado: EstadoPessoa;
  // Áudio recebido; a tela toca num <audio autoplay>.
  audio: MediaStream | null;
  // Câmera (2.4): vídeo que viaja no mesmo fluxo da voz.
  camera: MediaStream | null;
  // Live (2.5): tela ou janela, num fluxo à parte (vídeo e, se tiver, o som).
  live: MediaStream | null;
}

// Som da Live vindo de fora do seletor de tela (2.5b: um aplicativo capturado
// no app Linux). Quem cria entrega a trilha; parar solta a captura.
export interface SomExterno {
  trilha: MediaStreamTrack;
  parar(): void;
}

// Falha ao ligar câmera ou Live; a tela mostra e a pessoa tenta de novo.
// "som-live": a Live seguiu só com a imagem.
export type ErroMidia = "camera" | "live" | "live-sem-imagem" | "som-live";

export type ErroChamada = "microfone" | "sem-webrtc" | "sem-conexao" | "cheia" | "sem-acesso" | "outra-janela" | "caiu";

export type FaseChamada =
  | { fase: "fora"; erro?: ErroChamada }
  | { fase: "entrando"; serverId: string; channelId: string }
  | { fase: "dentro"; serverId: string; channelId: string };

type Enviador = Pick<RTCRtpSender, "replaceTrack">;

interface Par {
  conexao: Conexao;
  // Quem ofereceu refaz a conexão se falhar.
  ofereci: boolean;
  tentativas: number;
  pessoa: Pessoa;
  // O fluxo em que a nossa voz viaja: a câmera vai junto, a Live num fluxo à parte.
  fluxoVoz: MediaStream | null;
  voz: Enviador[];
  camera: RTCRtpSender[];
  live: RTCRtpSender[];
  // Id do fluxo da voz da outra pessoa: vídeo nele é câmera, vídeo em outro é Live.
  vozDela: string | null;
  // Mudou a mídia enquanto negociava: negociar de novo quando assentar.
  refazer: boolean;
}

// Identifica a conexão pelo usuário ICE: uma oferta com o mesmo usuário é só uma
// renegociação (ligar câmera ou Live); outro usuário é uma conexão nova.
// A voz padrão do WebRTC vai a ~32 kbps e com corte de agudos em algumas redes,
// o que soa "abafado". Pede 96 kbps, sem corte de silêncio, só para a voz (opus).
export function vozMaisClara(sdp: string): string {
  const opus = sdp.match(/^a=rtpmap:(\d+) opus\/48000/m)?.[1];
  if (opus === undefined) return sdp;
  const linha = new RegExp(`^(a=fmtp:${opus} .*?)\\r?$`, "m");
  return sdp.replace(linha, (inteira, base: string) => {
    const extras = ["maxaveragebitrate=96000", "usedtx=0", "stereo=0", "useinbandfec=1"].filter(
      (p) => !base.includes(`${p.split("=")[0]}=`),
    );
    return base + (extras.length ? `;${extras.join(";")}` : "") + (inteira.endsWith("\r") ? "\r" : "");
  });
}

export function usuarioIce(sdp: string | undefined): string | null {
  return sdp?.match(/^a=ice-ufrag:(\S+)/m)?.[1] ?? null;
}

// Acima de 1 o som é amplificado pela tela (Web Audio); o elemento <audio> só vai até 100%.
export const VOLUME_MAXIMO = 2;

export class Chamada {
  readonly #porta: PortaChamada;
  #ice = SERVIDORES_ICE;
  #fase: FaseChamada = { fase: "fora" };
  #microfone: MediaStream | null = null;
  #mudo = false;
  #surdo = false;
  // Administração: silêncio e ensurdecimento no servidor inteiro (vêm do servidor).
  // Quem é afetado não consegue desfazer; os outros deixam de ouvir a voz de quem está silenciado.
  #moderacao: Moderacao | null = null;
  #idConta = "";
  #pedidoMicrofone = 0;
  #aplicandoMicrofone = Promise.resolve();
  #microfonesPendentes = new Set<MediaStream>();
  #microfoneId: string | null = null;
  #ruido: NivelRuido = "baixa";
  #saidaId: string | null = null;
  // Soundboard: volume próprio e avisos de quem tocou o quê (somem sozinhos).
  #soundboard: Soundboard | null = null;
  #avisosDeSom: AvisoDeSom[] = [];
  #camera: MediaStream | null = null;
  #live: MediaStream | null = null;
  #pedidoLive: AbortController | null = null;
  // Qualidade da Live em andamento, para limitar a taxa de envio a cada pessoa que assiste.
  #qualidadeLive: { altura: AlturaDaLive; fps: FpsDaLive } | null = null;
  #somDaLive: SomExterno | null = null;
  #chat: MensagemDaChamada[] = [];
  #juntos: EstadoJuntos | null = null;
  #erroMidia: ErroMidia | null = null;
  // Volume de cada pessoa só para quem ouve (0 a 2, ou seja, até 200%); vale até fechar o app.
  #volumes = new Map<string, number>();
  // Volume da Live de cada pessoa, à parte da voz (0 a 1).
  #volumesLive = new Map<string, number>();
  // Como no Discord, a Live de outra pessoa só chega à tela depois de "Assistir".
  #assistindo = new Set<string>();
  // De quem cada pessoa da chamada assiste a Live (o que ela mandou por último).
  #espectadores = new Map<string, readonly string[]>();
  // Mudo e ensurdecido que cada pessoa da chamada avisou.
  #estados = new Map<string, { muted: boolean; deafened: boolean }>();
  // A mídia do Juntos que esta pessoa abriu (chave da mídia).
  #juntosAberto: string | null = null;
  // Chave do quadro em foco ("<id>", "<id>-live", "eu-live" ou "juntos").
  #foco: string | null = null;
  #pares = new Map<string, Par>();
  // Quem está em cada chamada, por servidor (para a lista de canais).
  #chamadas = new Map<string, EstadoChamada[]>();
  // Por canal: quando a chamada abriu (no relógio deste aparelho) e o status dela.
  #infos = new Map<string, { desde: number; status: string }>();
  // Muda a cada entrada e saída: respostas de uma chamada antiga são ignoradas.
  #geracao = 0;
  #acordadaEm = Date.now();

  // Muda a cada novidade: o React compara este número para redesenhar.
  #versao = 0;

  constructor(porta: PortaChamada) {
    this.#porta = porta;
    this.#soundboard = porta.sons ? new Soundboard(porta.sons, 1, () => this.#saidaId) : null;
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
    return this.#mudo || this.mudoPeloServidor;
  }
  // Ensurdecer: não ouve ninguém e o microfone também fica fechado.
  get surdo(): boolean {
    return this.#surdo || this.surdoPeloServidor;
  }
  // Um admin silenciou (ou ensurdeceu) esta pessoa no servidor inteiro.
  get mudoPeloServidor(): boolean {
    return this.silenciadoNoServidor(this.#idConta);
  }
  get surdoPeloServidor(): boolean {
    return this.#moderacao?.deafened.has(this.#idConta) ?? false;
  }
  // Só o que a própria pessoa escolheu (sem o que um admin impôs).
  get mudoProprio(): boolean {
    return this.#mudo;
  }
  get surdoProprio(): boolean {
    return this.#surdo;
  }
  // Marcada como silenciada pelo admin (a marca em si, sem contar o ensurdecimento).
  marcadoMudoNoServidor(id: string): boolean {
    return this.#moderacao?.muted.has(id) ?? false;
  }
  // Silenciada (ou ensurdecida) no servidor: o microfone dela fica fechado e ninguém ouve.
  silenciadoNoServidor(id: string): boolean {
    return (this.#moderacao?.muted.has(id) || this.#moderacao?.deafened.has(id)) ?? false;
  }
  ensurdecidoNoServidor(id: string): boolean {
    return this.#moderacao?.deafened.has(id) ?? false;
  }
  // O estado de administração do servidor da chamada (null: ainda não lido).
  definirModeracao(moderacao: Moderacao | null, idConta: string): void {
    this.#moderacao = moderacao;
    this.#idConta = idConta;
    this.#abrirOuFecharMicrofone();
    this.#avisar();
  }
  // Admin ou dono: leva a pessoa (numa chamada deste servidor) para outro canal de voz.
  moverPessoa(userId: string, channelId: string): boolean {
    return this.#porta.enviar({ type: "call.move", userId, channelId });
  }
  get microfoneId(): string | null {
    return this.#microfoneId;
  }
  get ruido(): NivelRuido {
    return this.#ruido;
  }
  get cameraLocal(): MediaStream | null {
    return this.#camera;
  }
  get liveLocal(): MediaStream | null {
    return this.#live;
  }
  get chat(): readonly MensagemDaChamada[] {
    return this.#chat;
  }

  // false: fora da chamada ou sem conexão agora (o texto fica na caixa).
  enviarChat(texto: string): boolean {
    if (this.#fase.fase !== "dentro") return false;
    return this.#porta.enviar({ type: "call.chat", text: texto });
  }

  volumeDe(id: string): number {
    return this.#volumes.get(id) ?? 1;
  }
  definirVolume(id: string, volume: number): void {
    this.#volumes.set(id, Math.min(VOLUME_MAXIMO, Math.max(0, volume)));
    this.#avisar();
  }

  volumeLiveDe(id: string): number {
    return this.#volumesLive.get(id) ?? 1;
  }
  definirVolumeLive(id: string, volume: number): void {
    this.#volumesLive.set(id, Math.min(1, Math.max(0, volume)));
    this.#avisar();
  }

  get telaEmFoco(): string | null {
    return this.#foco;
  }

  assistindoLive(id: string): boolean {
    return this.#assistindo.has(id);
  }
  // O próprio id em call.watching anuncia a transmissão sem enviar mídia.
  // Versões anteriores só avisavam da Live pela chegada do vídeo.
  liveDisponivel(id: string): boolean {
    return this.#espectadores.get(id)?.includes(id) === true || !!this.#pares.get(id)?.pessoa.live;
  }
  assistirLive(id: string, sim: boolean): void {
    if (sim === this.#assistindo.has(id)) return;
    if (sim) this.#assistindo.add(id);
    else this.#assistindo.delete(id);
    if (!sim && this.#foco === `${id}-live`) this.#foco = null;
    this.#contarAssistindo();
    this.#avisar();
  }
  // Outras pessoas da chamada que assistem a Live da conta id (a própria inclusive).
  espectadoresDe(id: string): string[] {
    return [...this.#espectadores].filter(([de, ids]) => de !== id && this.#pares.has(de) && ids.includes(id)).map(([de]) => de);
  }
  #contarAssistindo(): void {
    if (this.#fase.fase !== "dentro") return;
    const ids = [...this.#assistindo];
    if (this.#live && this.#idConta) ids.push(this.#idConta);
    this.#porta.enviar({ type: "call.watching", ids });
  }
  // Mudo e ensurdecido por escolha própria (o que um admin impõe todos já sabem).
  // Ao entrar só avisa quem já está mudo ou surdo; ao alternar, sempre.
  #anunciarEstado(sempre = false): void {
    if (this.#fase.fase === "dentro" && (sempre || this.#mudo || this.#surdo)) this.#porta.enviar({ type: "call.status", muted: this.#mudo, deafened: this.#surdo });
  }
  // Mudo e ensurdecido de outra pessoa da chamada, como ela avisou.
  estadoDe(id: string): { muted: boolean; deafened: boolean } {
    return this.#estados.get(id) ?? { muted: false, deafened: false };
  }

  get assistindoJuntos(): boolean {
    return this.#juntos !== null && this.#juntosAberto === chaveMidia(this.#juntos.midia);
  }
  assistirJuntos(sim: boolean): void {
    this.#juntosAberto = sim && this.#juntos ? chaveMidia(this.#juntos.midia) : null;
    if (!sim && this.#foco === "juntos") this.#foco = null;
    this.#avisar();
  }
  // Só quem colocou troca ou encerra para todos; se ela saiu da chamada, qualquer um.
  get juntosEhMeu(): boolean {
    const dono = this.#juntos?.dono;
    return dono == null || !this.#pares.has(dono);
  }
  // null: volta a mostrar todas lado a lado.
  focarTela(chave: string | null): void {
    this.#foco = chave;
    this.#avisar();
  }

  get juntos(): EstadoJuntos | null {
    return this.#juntos;
  }

  // Onde a atividade deve estar agora, em segundos.
  posicaoJuntos(agora = Date.now()): number {
    const j = this.#juntos;
    if (j === null) return 0;
    return j.tocando ? j.posicao + (agora - j.em) / 1000 : j.posicao;
  }

  // Começa, pausa, avança ou (midia null) encerra a atividade para a sala.
  definirJuntos(midia: MidiaJuntos | null, tocando: boolean, posicao: number): boolean {
    if (this.#fase.fase !== "dentro") return false;
    const p = Math.min(POSICAO_JUNTOS_MAXIMA, Math.max(0, posicao));
    if (!this.#porta.enviar({ type: "call.together", media: midia, playing: tocando, position: p })) return false;
    const antes = this.#juntos;
    const mesma = antes !== null && midia !== null && mesmaMidia(antes.midia, midia);
    // Pausar ou avançar a mídia de outra pessoa não a torna sua.
    const dono = mesma && !this.juntosEhMeu ? antes?.dono : null;
    this.#juntos = midia === null ? null : { de: null, midia, tocando, posicao: p, em: Date.now(), dono };
    // Quem coloca já assiste.
    if (midia !== null && !mesma) this.#juntosAberto = chaveMidia(midia);
    this.#avisar();
    return true;
  }

  get erroMidia(): ErroMidia | null {
    return this.#erroMidia;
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
    // Antes do "calls.get": a resposta já vem com o cronômetro e o status.
    this.#porta.enviar({ type: "call.info.enable" });
    this.#porta.enviar({ type: "calls.get", serverId });
  }

  async entrar(serverId: string, channelId: string): Promise<void> {
    this.#encerrar();
    const geracao = this.#geracao;
    this.#mudar({ fase: "entrando", serverId, channelId });
    if (this.#porta.temWebrtc?.() === false) {
      this.#sairCom("sem-webrtc");
      return;
    }
    const turn = this.#porta.turn?.(serverId, channelId).catch(() => null);
    let microfone: MediaStream;
    try {
      microfone = await this.#porta.microfone(this.#microfoneId, this.#ruido);
    } catch {
      if (geracao === this.#geracao) this.#sairCom("microfone");
      return;
    }
    if (geracao !== this.#geracao) {
      for (const trilha of microfone.getTracks()) trilha.stop();
      return;
    }
    this.#microfone = microfone;
    this.#abrirOuFecharMicrofone();
    this.#vigiarMicrofone(microfone);
    this.#vigiarSono();
    if (turn) {
      const servidor = await turn;
      if (geracao !== this.#geracao) return;
      if (servidor) this.#ice = [...SERVIDORES_ICE, servidor];
    }
    // 2.3: avisa que esta janela entende o chat; versões antigas não mandam e não o recebem.
    this.#porta.enviar({ type: "call.chat.enable" });
    if (this.#soundboard) this.#porta.enviar({ type: "call.sound.enable" });
    if (!this.#porta.enviar({ type: "call.join", serverId, channelId })) this.#sairCom("sem-conexao");
  }

  // O computador dormiu durante a chamada: ao acordar, sai em vez de voltar
  // sozinho com o microfone aberto.
  #vigiarSono(): void {
    const geracao = this.#geracao;
    this.#acordadaEm = Date.now();
    this.#porta.agendar(() => {
      if (geracao !== this.#geracao) return;
      if (Date.now() - this.#acordadaEm <= SONO_MS) return this.#vigiarSono();
      this.#porta.enviar({ type: "call.leave" });
      this.#sairCom("caiu");
    }, VIGIA_SONO_MS);
  }

  sair(): void {
    if (this.#fase.fase === "fora") return;
    this.#porta.enviar({ type: "call.leave" });
    this.#sairCom(undefined);
  }

  alternarMudo(): void {
    if (this.mudoPeloServidor) return;
    // Sair do mudo enquanto está surdo também volta a ouvir.
    if (this.#surdo) this.#surdo = false;
    else this.#mudo = !this.#mudo;
    this.#abrirOuFecharMicrofone();
    this.#anunciarEstado(true);
    this.#avisar();
  }

  alternarSurdo(): void {
    if (this.surdoPeloServidor) return;
    this.#surdo = !this.#surdo;
    this.#abrirOuFecharMicrofone();
    this.#anunciarEstado(true);
    this.#avisar();
  }

  #abrirOuFecharMicrofone(): void {
    for (const trilha of this.#microfone?.getAudioTracks() ?? []) trilha.enabled = !this.mudo && !this.surdo;
  }

  // Troca o microfone (null: o padrão do sistema) antes ou durante a chamada,
  // sem derrubar ninguém nem desfazer o mudo.
  async trocarMicrofone(id: string | null, ruido: NivelRuido = this.#ruido): Promise<boolean> {
    const pedido = ++this.#pedidoMicrofone;
    if (this.#microfone === null) {
      if (this.#fase.fase === "entrando") return false;
      this.#microfoneId = id;
      this.#ruido = ruido;
      this.#avisar();
      return true;
    }
    let novo: MediaStream;
    try {
      novo = await this.#porta.microfone(id, ruido);
    } catch {
      return false;
    }
    if (pedido !== this.#pedidoMicrofone) {
      for (const t of novo.getTracks()) t.stop();
      return false;
    }
    this.#microfonesPendentes.add(novo);
    // Só a troca nos emissores precisa de fila. Um pedido lento de permissão
    // não pode travar a escolha seguinte. Até confirmar, a trilha fica muda.
    const trilha = novo.getAudioTracks()[0];
    if (trilha) trilha.enabled = false;
    const aplicar = this.#aplicandoMicrofone.then(async () => {
      const antigo = this.#microfone;
      if (pedido !== this.#pedidoMicrofone || !antigo || !trilha) return false;
      const trocados = new Set<Enviador>();
      // Inclui quem entrar enquanto replaceTrack estiver pendente.
      while (pedido === this.#pedidoMicrofone) {
        const faltam = [...this.#pares.values()].flatMap((par) => par.voz).filter((e) => !trocados.has(e));
        if (!faltam.length) {
          this.#microfonesPendentes.delete(novo);
          this.#microfone = novo;
          this.#microfoneId = id;
          this.#ruido = ruido;
          this.#abrirOuFecharMicrofone();
          for (const velha of antigo.getTracks()) velha.stop();
          this.#vigiarMicrofone(novo);
          this.#avisar();
          return true;
        }
        const resultados = await Promise.allSettled(faltam.map(async (e) => {
          await e.replaceTrack(trilha);
          trocados.add(e);
        }));
        if (resultados.some((r) => r.status === "rejected")) break;
      }
      await Promise.allSettled([...trocados].map((e) => e.replaceTrack(antigo.getAudioTracks()[0] ?? null)));
      return false;
    });
    this.#aplicandoMicrofone = aplicar.then(() => {}, () => {});
    const ok = await aplicar;
    if (!ok && this.#microfonesPendentes.delete(novo)) for (const t of novo.getTracks()) t.stop();
    return ok;
  }

  // O microfone sumiu (desligaram o fone): volta para o padrão do sistema.
  #vigiarMicrofone(fluxo: MediaStream): void {
    fluxo.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (this.#microfone === fluxo && this.#fase.fase === "dentro") void this.trocarMicrofone(null);
    });
  }

  // Saída de som (fone ou alto-falante); null: o padrão do sistema. A tela
  // aplica o id nos elementos de áudio e vídeo.
  get saidaId(): string | null {
    return this.#saidaId;
  }
  definirSaida(id: string | null): void {
    this.#saidaId = id;
    this.#avisar();
  }

  // Soundboard · volume só de quem ouve (0 a 1); a tela guarda como preferência.
  get volumeSons(): number {
    return this.#soundboard?.volume ?? 1;
  }
  definirVolumeSons(v: number): void {
    this.#soundboard?.definirVolume(v);
    this.#avisar();
  }
  get temSoundboard(): boolean {
    return this.#soundboard !== null;
  }
  get avisosDeSom(): readonly AvisoDeSom[] {
    return this.#avisosDeSom;
  }
  // A lista do servidor chegou (ou mudou): guarda nomes para o aviso e tira os apagados.
  conhecerSons(sons: readonly SomDoServidor[]): void {
    this.#soundboard?.conhecer(sons);
  }
  esquecerSom(soundId: string): void {
    this.#soundboard?.esquecer(soundId);
  }
  // Pede ao servidor para tocar o som na chamada (todos ouvem, inclusive quem pediu).
  // false: fora da chamada ou sem conexão agora.
  tocarSom(soundId: string): boolean {
    if (this.#fase.fase !== "dentro") return false;
    return this.#porta.enviar({ type: "call.sound", serverId: this.#fase.serverId, channelId: this.#fase.channelId, soundId });
  }

  // 2.4 · Câmera.
  async ligarCamera(): Promise<boolean> {
    if (this.#fase.fase !== "dentro" || this.#camera !== null) return false;
    const geracao = this.#geracao;
    this.#erroMidia = null;
    let fluxo: MediaStream;
    try {
      fluxo = await this.#porta.camera();
    } catch {
      if (geracao === this.#geracao) {
        this.#erroMidia = "camera";
        this.#avisar();
      }
      return false;
    }
    if (geracao !== this.#geracao || this.#camera !== null) {
      for (const trilha of fluxo.getTracks()) trilha.stop();
      return false;
    }
    this.#camera = fluxo;
    fluxo.getVideoTracks()[0]?.addEventListener("ended", () => this.desligarCamera());
    for (const [id, par] of this.#pares) {
      this.#adicionar(par, fluxo, par.fluxoVoz, "camera");
      void this.#renegociar(id);
    }
    this.#avisar();
    return true;
  }

  desligarCamera(): void {
    const fluxo = this.#camera;
    if (fluxo === null) return;
    this.#camera = null;
    for (const trilha of fluxo.getTracks()) trilha.stop();
    for (const [id, par] of this.#pares) {
      this.#remover(par, "camera");
      void this.#renegociar(id);
    }
    this.#avisar();
  }

  // 2.5 · Live: a tela inteira ou uma janela, com ou sem som.
  // somExterno (2.5b): o som vem de outro lugar (um aplicativo no app Linux);
  // a tela é pedida sem som. Se só o som falhar, a Live segue com a imagem.
  async iniciarLive(opcoes: OpcoesLive, somExterno?: Promise<SomExterno> | ((sinal: AbortSignal) => Promise<SomExterno>)): Promise<boolean> {
    if (this.#fase.fase !== "dentro" || this.#live || this.#pedidoLive) {
      if (typeof somExterno !== "function") void somExterno?.then((s) => s.parar(), () => {});
      return false;
    }
    const pedido = new AbortController();
    this.#pedidoLive = pedido;
    this.#erroMidia = null;
    let tela: MediaStream | undefined;
    let som: SomExterno | undefined;
    pedido.signal.addEventListener("abort", () => {
      for (const t of tela?.getTracks() ?? []) t.stop();
      som?.parar();
    }, { once: true });
    // Tratar a rejeição desde o clique, mesmo com o seletor ainda aberto.
    const captura = typeof somExterno === "function" ? somExterno(pedido.signal) : somExterno;
    const audio = captura?.then((s) => {
      if (pedido.signal.aborted) s.parar();
      else som = s;
    }, () => {});
    try {
      const fluxo = await this.#porta.tela(somExterno ? { ...opcoes, som: false } : opcoes);
      if (pedido.signal.aborted) {
        for (const t of fluxo.getTracks()) t.stop();
        return false;
      }
      tela = fluxo;
      const video = fluxo.getVideoTracks()[0];
      if (video) video.contentHint = opcoes.fps === 60 ? "motion" : "detail";
      video?.addEventListener("ended", () => {
        if (this.#pedidoLive === pedido || this.#live === fluxo) this.pararLive();
      });
      if (!video || video.readyState === "ended" || (await this.#porta.imagemChega?.(fluxo)) === false) {
        if (!pedido.signal.aborted) this.#erroMidia = "live-sem-imagem";
        return false;
      }
      await audio;
      if (pedido.signal.aborted) return false;
      if (som) {
        fluxo.addTrack(som.trilha);
        this.#somDaLive = som;
      } else if (somExterno) this.#erroMidia = "som-live";
      this.#live = fluxo;
      this.#qualidadeLive = opcoes.altura && opcoes.fps ? { altura: opcoes.altura, fps: opcoes.fps } : null;
      this.#pedidoLive = null;
      this.#contarAssistindo();
      this.#avisar();
      return true;
    } catch {
      if (!pedido.signal.aborted) this.#erroMidia = "live";
      return false;
    } finally {
      if (this.#pedidoLive === pedido) {
        this.#pedidoLive = null;
        pedido.abort();
        this.#avisar();
      }
    }
  }

  pararLive(): void {
    this.#pedidoLive?.abort();
    this.#pedidoLive = null;
    const fluxo = this.#live;
    if (fluxo === null) return;
    this.#live = null;
    this.#qualidadeLive = null;
    for (const [id, ids] of this.#espectadores) this.#espectadores.set(id, ids.filter((alvo) => alvo !== this.#idConta));
    for (const trilha of fluxo.getTracks()) trilha.stop();
    this.#somDaLive?.parar();
    this.#somDaLive = null;
    this.#contarAssistindo();
    for (const [id, par] of this.#pares) {
      if (!par.live.length) continue;
      this.#remover(par, "live");
      void this.#renegociar(id);
    }
    this.#avisar();
  }

  #atualizarEspectador(id: string, par: Par): boolean {
    const fluxo = this.#live;
    if (!fluxo) return false;
    const pediu = this.#espectadores.get(id)?.includes(this.#idConta) === true;
    if (pediu === (par.live.length > 0)) return false;
    if (pediu) this.#adicionar(par, fluxo, fluxo, "live");
    else this.#remover(par, "live");
    return true;
  }

  limparErroMidia(): void {
    if (this.#erroMidia === null) return;
    this.#erroMidia = null;
    this.#avisar();
  }

  #adicionar(par: Par, fluxo: MediaStream, junto: MediaStream | null, tipo: "camera" | "live"): void {
    if (junto === null) return;
    const trilhas = tipo === "camera" ? fluxo.getVideoTracks() : fluxo.getTracks();
    for (const trilha of trilhas) {
      const enviador = par.conexao.addTrack(trilha, junto);
      par[tipo].push(enviador);
      if (tipo === "live" && trilha.kind === "video") void this.#limitarEnvio(enviador, true);
    }
  }

  // Taxa e quadros por segundo da Live. Logo depois do addTrack alguns navegadores ainda não têm
  // "encodings"; nesse caso tenta de novo uma vez, já com a negociação andando.
  async #limitarEnvio(enviador: RTCRtpSender, repetir: boolean): Promise<void> {
    const q = this.#qualidadeLive;
    if (q === null) return;
    try {
      const parametros = enviador.getParameters();
      if (!parametros.encodings?.length) throw new Error("sem encodings");
      parametros.encodings[0] = { ...parametros.encodings[0], maxBitrate: bitrateDaLive(q.altura, q.fps), maxFramerate: q.fps };
      parametros.degradationPreference = "maintain-resolution";
      await enviador.setParameters(parametros);
    } catch {
      if (repetir) this.#porta.agendar(() => void this.#limitarEnvio(enviador, false), 1000);
    }
  }

  async #descrever(conexao: Conexao, tipo: "offer" | "answer"): Promise<void> {
    this.#soVp8(conexao);
    const descricao = await (tipo === "offer" ? conexao.createOffer() : conexao.createAnswer());
    await conexao.setLocalDescription(
      descricao?.sdp === undefined ? descricao : { type: descricao.type, sdp: vozMaisClara(descricao.sdp) },
    );
  }

  // O servidor recusa descrições com mais de SDP_MAXIMO_CARACTERES. Com todos os
  // codecs de vídeo, câmera e Live juntas passam disso (~10,6 mil); só VP8 dá ~5,8 mil (mais um H264, pouco acima).
  // Vale também para as linhas de vídeo criadas por ofertas das outras pessoas.
  #soVp8(conexao: Conexao): void {
    try {
      const todos = RTCRtpSender.getCapabilities?.("video")?.codecs ?? [];
      const vp8 = todos.filter((c) => /^video\/(VP8|rtx)$/i.test(c.mimeType));
      if (!vp8.some((c) => /VP8/i.test(c.mimeType))) return;
      // Um só H264 (baseline, modo 1) para a Live do app Linux: o vídeo de canvas
      // do WebKit não sai em VP8. Os outros aparelhos precisam aceitá-lo.
      const h264 = todos.find(
        (c) => /^video\/H264$/i.test(c.mimeType) && /packetization-mode=1/.test(c.sdpFmtpLine ?? "") && /profile-level-id=42e01f/i.test(c.sdpFmtpLine ?? ""),
      );
      const livePrecisaH264 = h264 !== undefined && this.#porta.liveEmH264?.() === true;
      const trilhaLive = this.#live?.getVideoTracks()[0];
      for (const transceptor of conexao.getTransceivers()) {
        if (transceptor.receiver.track.kind !== "video") continue;
        const daLive = livePrecisaH264 && trilhaLive !== undefined && transceptor.sender.track === trilhaLive;
        transceptor.setCodecPreferences(daLive ? [h264] : h264 === undefined ? vp8 : [...vp8, h264]);
      }
    } catch {
      // Sem controle de codec: segue com os padrões.
    }
  }

  #remover(par: Par, tipo: "camera" | "live"): void {
    for (const enviador of par[tipo]) {
      try {
        par.conexao.removeTrack(enviador);
      } catch {
        // a conexão já fechou
      }
    }
    par[tipo] = [];
  }

  infoDe(channelId: string): { desde: number; status: string } | undefined {
    return this.#infos.get(channelId);
  }

  definirStatus(texto: string): void {
    this.#porta.enviar({ type: "call.topic", text: texto });
  }

  receber(evento: EventoChamada | { type: "reconectou" }): void {
    const fase = this.#fase;
    switch (evento.type) {
      case "reconectou":
        this.#chamadas.clear();
        this.#infos.clear();
        this.#avisar();
        // O servidor já tirou esta janela da chamada: entra de novo no mesmo canal,
        // com o mudo e o surdo de antes. Câmera e Live precisam ser ligadas outra vez.
        // shortcut: se a pessoa entrou por outro aparelho durante a queda, este aparelho a traz de volta; o servidor teria de avisar.
        if (fase.fase === "fora") return;
        if (Date.now() - this.#acordadaEm > SONO_MS) this.#sairCom("caiu");
        else void this.entrar(fase.serverId, fase.channelId);
        return;
      case "call.info":
        for (const c of evento.calls) this.#infos.set(c.channelId, { desde: Date.now() - c.elapsed, status: c.status });
        this.#avisar();
        return;
      case "calls.state": {
        this.#chamadas.set(evento.serverId, evento.calls);
        if (fase.fase === "dentro" && fase.serverId === evento.serverId) {
          const daqui = evento.calls.find((c) => c.channelId === fase.channelId)?.participants ?? [];
          for (const id of [...this.#pares.keys()]) {
            if (daqui.includes(id)) continue;
            this.#fechar(id);
            this.#espectadores.delete(id);
            this.#estados.delete(id);
            this.#assistindo.delete(id);
          }
        }
        this.#avisar();
        return;
      }
      case "call.joined":
        if (fase.fase !== "entrando" || fase.serverId !== evento.serverId || fase.channelId !== evento.channelId) return;
        this.#mudar({ fase: "dentro", serverId: evento.serverId, channelId: evento.channelId });
        // Diz ao servidor que esta janela entende "call.watching" e o dono do Juntos.
        this.#contarAssistindo();
        this.#anunciarEstado();
        for (const id of evento.participants) void this.#oferecer(id, 0);
        return;
      case "call.error":
        if (fase.fase === "entrando" && fase.serverId === evento.serverId && fase.channelId === evento.channelId) {
          this.#sairCom(evento.error === "full" ? "cheia" : "sem-acesso");
        }
        return;
      case "call.moved":
        // Um admin levou esta pessoa para outro canal de voz: entra nele.
        if (fase.fase !== "fora") void this.entrar(evento.serverId, evento.channelId);
        return;
      case "call.left":
        if (fase.fase !== "fora") this.#sairCom(evento.reason === "elsewhere" ? "outra-janela" : evento.reason === "removed" ? "sem-acesso" : undefined);
        return;
      case "call.together": {
        if (fase.fase !== "dentro") return;
        const antes = this.#juntos;
        // A mídia que esta janela colocou continua dela enquanto for a mesma.
        const minha = antes !== null && antes.dono === null && evento.media !== null && mesmaMidia(antes.midia, evento.media);
        this.#juntos =
          evento.media === null
            ? null
            : { de: evento.from, midia: evento.media, tocando: evento.playing, posicao: evento.position, em: Date.now(), dono: minha ? null : evento.owner };
        this.#avisar();
        return;
      }
      case "call.sound": {
        if (fase.fase !== "dentro" || fase.serverId !== evento.serverId || fase.channelId !== evento.channelId || !this.#soundboard) return;
        // Quem está silenciada no servidor não fala, nem por som.
        if (this.silenciadoNoServidor(evento.userId)) return;
        const geracao = this.#geracao;
        void this.#soundboard.receber(evento.serverId, evento.soundId, evento.userId, this.surdo).then((aviso) => {
          if (aviso === null || geracao !== this.#geracao) return;
          this.#avisosDeSom = [...this.#avisosDeSom, aviso].slice(-3);
          this.#avisar();
          this.#porta.agendar(() => {
            this.#avisosDeSom = this.#avisosDeSom.filter((a) => a !== aviso);
            this.#avisar();
          }, DURACAO_AVISO_SOM_MS);
        });
        return;
      }
      case "call.status":
        if (fase.fase !== "dentro") return;
        this.#estados.set(evento.from, { muted: evento.muted, deafened: evento.deafened });
        this.#avisar();
        return;
      case "call.watching": {
        if (fase.fase !== "dentro") return;
        const id = evento.from;
        const terminou = this.#espectadores.get(id)?.includes(id) && !evento.ids.includes(id);
        this.#espectadores.set(id, this.#live ? evento.ids : evento.ids.filter((alvo) => alvo !== this.#idConta));
        const par = this.#pares.get(id);
        if (par && this.#atualizarEspectador(id, par)) void this.#renegociar(id);
        if (terminou) {
          if (par) par.pessoa = { ...par.pessoa, live: null };
          this.assistirLive(id, false);
        }
        this.#avisar();
        return;
      }
      case "call.chat":
        if (fase.fase !== "dentro") return;
        this.#chat = [...this.#chat, { de: evento.from, texto: evento.text, em: evento.sentAt }].slice(-CHAT_GUARDADO);
        this.#avisar();
        return;
      case "call.signal":
        if (fase.fase !== "dentro") return;
        if (evento.description.type === "answer") void this.#aceitarResposta(evento.from, evento.description);
        else if (this.#mesmaConexao(evento.from, evento.description))
          void this.#renegociarResposta(evento.from, evento.description);
        else void this.#responder(evento.from, evento.description);
    }
  }

  #novoPar(id: string, ofereci: boolean, tentativas: number): Par {
    this.#fechar(id);
    const conexao = this.#porta.criarConexao({ iceServers: this.#ice, bundlePolicy: "max-bundle" });
    const par: Par = {
      conexao,
      ofereci,
      tentativas,
      pessoa: { estado: "conectando", audio: null, camera: null, live: null },
      fluxoVoz: this.#microfone,
      voz: [],
      camera: [],
      live: [],
      vozDela: null,
      refazer: false,
    };
    this.#pares.set(id, par);
    for (const trilha of this.#microfone?.getAudioTracks() ?? [])
      par.voz.push(conexao.addTrack(trilha, this.#microfone as MediaStream));
    // Quem entra depois já recebe a câmera. A Live exige pedido. Quem responde
    // precisa negociar de novo: a resposta não pode criar linhas de mídia novas.
    if (this.#camera !== null) this.#adicionar(par, this.#camera, par.fluxoVoz, "camera");
    this.#atualizarEspectador(id, par);
    par.refazer = !ofereci && (this.#camera !== null || par.live.length > 0);
    conexao.addEventListener("track", (evento) => {
      if (this.#pares.get(id) !== par) return;
      const fluxo = evento.streams[0] ?? new MediaStream([evento.track]);
      // A primeira voz que chega define o fluxo da pessoa.
      if (par.vozDela === null && evento.track.kind === "audio") par.vozDela = fluxo.id;
      if (fluxo.id === par.vozDela) {
        par.pessoa = evento.track.kind === "audio" ? { ...par.pessoa, audio: fluxo } : { ...par.pessoa, camera: fluxo };
      } else {
        par.pessoa = { ...par.pessoa, live: fluxo };
      }
      // A outra ponta tirou a câmera ou a Live: o fluxo perde o vídeo.
      fluxo.addEventListener("removetrack", () => {
        if (this.#pares.get(id) !== par || fluxo.getVideoTracks().length > 0) return;
        par.pessoa = fluxo.id === par.vozDela ? { ...par.pessoa, camera: null } : { ...par.pessoa, live: null };
        // A Live acabou: uma nova pede "Assistir" de novo, como no Discord.
        if (fluxo.id !== par.vozDela && !this.#espectadores.get(id)?.includes(id) && this.#assistindo.delete(id)) {
          if (this.#foco === `${id}-live`) this.#foco = null;
          this.#contarAssistindo();
        }
        this.#avisar();
      });
      this.#avisar();
    });
    conexao.addEventListener("connectionstatechange", () => {
      if (this.#pares.get(id) !== par) return;
      const estado = conexao.connectionState;
      if (estado === "connected") {
        // Deu certo: uma queda futura tem direito a novas tentativas.
        par.tentativas = 0;
        this.#estadoDe(par, "conectado");
      } else if (estado === "failed") {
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
      await this.#descrever(par.conexao, "offer");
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
      await this.#descrever(par.conexao, "answer");
      const descricao = await this.#descricaoCompleta(par.conexao);
      if (!this.#valido(geracao, id, par)) return;
      if (!this.#porta.enviar({ type: "call.signal", to: id, description: descricao })) this.#estadoDe(par, "falhou");
      else this.#negociarDeNovoSeFaltar(id, par);
    } catch {
      if (this.#valido(geracao, id, par)) this.#estadoDe(par, "falhou");
    }
  }

  async #aceitarResposta(id: string, resposta: DescricaoSessao): Promise<void> {
    const par = this.#pares.get(id);
    if (par === undefined || par.conexao.signalingState !== "have-local-offer") return;
    try {
      await par.conexao.setRemoteDescription(resposta);
      this.#negociarDeNovoSeFaltar(id, par);
    } catch {
      if (this.#pares.get(id) === par) this.#estadoDe(par, "falhou");
    }
  }

  // Oferta com o mesmo usuário ICE da conexão que já temos: só mudou a mídia.
  #mesmaConexao(id: string, oferta: DescricaoSessao): boolean {
    const par = this.#pares.get(id);
    const atual = usuarioIce(par?.conexao.remoteDescription?.sdp);
    return atual !== null && atual === usuarioIce(oferta.sdp);
  }

  #negociarDeNovoSeFaltar(id: string, par: Par): void {
    if (!par.refazer || par.conexao.signalingState !== "stable") return;
    par.refazer = false;
    void this.#renegociar(id);
  }

  // Oferta nova sobre a mesma conexão (a outra pessoa ligou ou desligou câmera ou Live).
  async #renegociar(id: string): Promise<void> {
    const par = this.#pares.get(id);
    if (par === undefined) return;
    if (par.conexao.signalingState !== "stable") {
      par.refazer = true;
      return;
    }
    const geracao = this.#geracao;
    try {
      await this.#descrever(par.conexao, "offer");
      const descricao = await this.#descricaoCompleta(par.conexao);
      if (!this.#valido(geracao, id, par)) return;
      // Câmera e Live ligadas e desligadas muitas vezes deixam linhas velhas:
      // uma conexão nova só leva o que está ligado agora.
      if (descricao.sdp.length > SDP_MAXIMO_CARACTERES) {
        void this.#oferecer(id, 0);
        return;
      }
      this.#porta.enviar({ type: "call.signal", to: id, description: descricao });
    } catch {
      // Sem a negociação o vídeo não chega, mas a voz continua.
    }
  }

  async #renegociarResposta(id: string, oferta: DescricaoSessao): Promise<void> {
    const par = this.#pares.get(id);
    if (par === undefined) return;
    const geracao = this.#geracao;
    try {
      if (par.conexao.signalingState === "have-local-offer") {
        // As duas pontas ofereceram ao mesmo tempo: quem ofereceu a conexão vence.
        if (par.ofereci) return;
        await par.conexao.setLocalDescription({ type: "rollback" });
        par.refazer = true;
      }
      await par.conexao.setRemoteDescription(oferta);
      await this.#descrever(par.conexao, "answer");
      const descricao = await this.#descricaoCompleta(par.conexao);
      if (!this.#valido(geracao, id, par)) return;
      this.#porta.enviar({ type: "call.signal", to: id, description: descricao });
      this.#negociarDeNovoSeFaltar(id, par);
    } catch {
      // Mantém a conexão como está.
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
    this.#ice = SERVIDORES_ICE;
    this.#pedidoMicrofone++;
    for (const fluxo of this.#microfonesPendentes) for (const t of fluxo.getTracks()) t.stop();
    this.#microfonesPendentes.clear();
    this.#aplicandoMicrofone = Promise.resolve();
    this.#pedidoLive?.abort();
    this.#pedidoLive = null;
    for (const id of [...this.#pares.keys()]) this.#fechar(id);
    for (const trilha of this.#microfone?.getTracks() ?? []) trilha.stop();
    for (const trilha of this.#camera?.getTracks() ?? []) trilha.stop();
    for (const trilha of this.#live?.getTracks() ?? []) trilha.stop();
    this.#somDaLive?.parar();
    this.#somDaLive = null;
    this.#chat = [];
    this.#soundboard?.limpar();
    this.#avisosDeSom = [];
    this.#juntos = null;
    this.#juntosAberto = null;
    this.#assistindo.clear();
    this.#espectadores.clear();
    this.#estados.clear();
    this.#foco = null;
    this.#microfone = null;
    this.#camera = null;
    this.#live = null;
    this.#erroMidia = null;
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
