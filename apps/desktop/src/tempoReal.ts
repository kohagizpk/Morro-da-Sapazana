// Avisos em tempo real (1.3.4b): cliente do /ws, sem React e sem o token.
//
// - Uma conexão por sessão. Quem guarda o token é o gerenciador da sessão: no
//   open, ele mesmo escreve o { type: "auth", token } pela função recebida.
//   Este arquivo nunca vê nem guarda o token.
// - Cada evento recebido é conferido (tamanho, campos exatos e UUIDs). Um quadro
//   fora do formato interrompe o tempo real; o texto da rede nunca é exibido.
// - Uma inscrição por vez: um comando de cada vez, esperando a confirmação.
//   Trocas rápidas viram uma só, para o último canal pedido. No máximo
//   LIMITE_COMANDOS a cada JANELA_COMANDOS_MS.
// - Prazos finitos para conectar, autenticar e confirmar. Falhou ou travou:
//   a conversa segue pelo HTTP.
// - Reconexão (1.3.5): queda de rede, prazo, 1001 ou 4002 tentam de novo em
//   1, 2, 4, 8 e 16 s (±10%), uma espera agendada por vez. Depois, só o botão.
//   O contador só zera depois de ESTAVEL_MS autenticado e com o canal desejado
//   confirmado. Protocolo, quadro inválido, 4008, 4029 e 4030 não religam sozinhos.
// - A "geração" muda a cada conexão e desligamento: eventos, fechamentos e
//   temporizadores de uma conexão antiga são ignorados.
import {
  type Presenca,
  type EventoWs,
  type ComandoWs,
  FORMATO_UUID,
  lerDescricaoSessao,
  idsAssistidos,
  midiaJuntosValida,
  posicaoJuntosValida,
  problemaNoTextoDaMensagem,
  WS_FECHAMENTO,
  WS_PRAZO_AUTENTICACAO_MS,
  statusDaChamadaValido,
} from "@sapazana/shared";
import type { Relogio } from "./sessao";

// O pedaço do WebSocket do navegador que usamos (substituível nos testes).
export type SocketTempoReal = Pick<WebSocket, "send" | "close" | "onopen" | "onmessage" | "onclose" | "onerror">;

export interface Alvo {
  serverId: string;
  channelId: string;
}

export interface PortaTempoReal {
  url: string;
  abrirSocket(url: string): SocketTempoReal;
  relogio: Relogio;
  // Número em [0, 1) para variar a espera da reconexão (padrão: Math.random).
  aleatorio?: () => number;
  // O gerenciador da sessão escreve o auth com o token dele. false: não há
  // sessão confirmada agora, nada foi enviado.
  autenticar(enviar: (texto: string) => void): boolean;
  inscrito(alvo: Alvo): void;
  novidade(alvo: Alvo): void;
  // Mensagem nova no chat do canal de voz da chamada em que esta conexão está.
  novidadeDaChamada?(alvo: Alvo): void;
  // Mensagem nova em qualquer canal ou conversa privada (não lidas e som).
  // Com isto, a conexão pede os avisos ("notices.enable") ao entrar.
  chatNovo?(aviso: { serverId: string | null; channelId: string; from: string }): void;
  // Com isto, a conexão pede "chat.mention" ao entrar.
  marcado?(aviso: { serverId: string; channelId: string; from: string }): void;
  sincronizarAmigos(): void;
  sincronizarDireta?(channelId?: string): void;
  sincronizarConvitesDiretos?(channelId?: string): void;
  // 1.4.8c. Sem serverId: reconexão, relê o que estiver aberto.
  sincronizarServidores?(): void;
  sincronizarCanais?(serverId?: string): void;
  sincronizarConvites?(serverId?: string): void;
  semAcesso(alvo: Alvo): void;
  // 2.1: eventos de chamada. reconectou: uma conexão nova foi autenticada; o
  // servidor já tirou esta janela de qualquer chamada da conexão anterior.
  chamada?(evento: EventoChamada | { type: "reconectou" }): void;
  // A conexão não está disponível (falhou, travou ou foi desligada).
  indisponivel(): void;
  // 4001 ou 4003 da conexão atual.
  sessaoRecusada(): void;
  avisar(): void;
}

export type MotivoPausa = "rede" | "servidor" | "limite" | "invalido" | "prazo";

export type EstadoTempoReal =
  | { fase: "desligado" }
  | { fase: "conectando" }
  | { fase: "ligado" }
  // Caiu e está esperando ou tentando de novo sozinho. O HTTP continua.
  | { fase: "reconectando"; motivo: MotivoPausa }
  // Interrompido: o HTTP continua; só a atualização automática parou.
  | { fase: "pausado"; motivo: MotivoPausa };

// Confirmações e conexão (incluindo o auth.ok).
export const PRAZO_TEMPO_REAL_MS = WS_PRAZO_AUTENTICACAO_MS;
// O servidor fecha acima de 20 em 10 s; a janela local tem folga de 1 s
// para diferenças de horário de chegada.
export const LIMITE_COMANDOS = 20;
export const JANELA_COMANDOS_MS = 11_000;
const FILA_CHAMADA_MAXIMA = 60;
// Esperas antes de cada tentativa automática; esgotadas, fica o botão Reconectar.
export const ESPERAS_RECONEXAO_MS = [1000, 2000, 4000, 8000, 16_000] as const;
// Tempo ligado e confirmado para uma queda voltar a contar do começo.
export const ESTAVEL_MS = 30_000;

// Espera da tentativa n (1 a 5) com variação de ±10%, para várias janelas não
// voltarem todas no mesmo instante. aleatorio em [0, 1).
export function esperaReconexao(tentativa: number, aleatorio: number): number {
  const base = ESPERAS_RECONEXAO_MS[Math.min(tentativa, ESPERAS_RECONEXAO_MS.length) - 1];
  return Math.round(base * (0.9 + 0.2 * Math.min(Math.max(aleatorio, 0), 1)));
}

// Os avisos têm menos de 200 bytes; o repasse de uma chamada (2.1) leva a
// descrição de conexão, de até SDP_MAXIMO_CARACTERES, com as quebras escapadas.
const EVENTO_MAXIMO_BYTES = 96 * 1024;

// 2.1: eventos que vão para o motor da chamada.
export type EventoChamada = Extract<
  EventoWs,
  { type: "calls.state" | "call.joined" | "call.error" | "call.left" | "call.signal" | "call.chat" | "call.together" | "call.watching" | "call.moved" | "call.status" | "call.sound" | "call.info" }
>;
const ids = (valor: unknown): valor is string[] => Array.isArray(valor) && valor.every(uuid);

const DESLIGADO: EstadoTempoReal = { fase: "desligado" };

const exatas = (objeto: Record<string, unknown>, chaves: string[]) =>
  Object.keys(objeto).length === chaves.length && chaves.every((chave) => Object.hasOwn(objeto, chave));
const uuid = (valor: unknown): valor is string => typeof valor === "string" && FORMATO_UUID.test(valor);

// Lê um quadro do servidor. null: qualquer desvio do contrato.
export function lerEventoWs(dados: unknown): EventoWs | null {
  if (typeof dados !== "string" || new TextEncoder().encode(dados).length > EVENTO_MAXIMO_BYTES) return null;
  let valor: unknown;
  try {
    valor = JSON.parse(dados);
  } catch {
    return null;
  }
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const o = valor as Record<string, unknown>;
  const alvo = uuid(o.serverId) && uuid(o.channelId);
  switch (o.type) {
    case "direct.invites.changed":
    case "direct.changed":
      return exatas(o, ["type", "channelId"]) && uuid(o.channelId) ? { type: o.type, channelId: o.channelId } : null;
    case "channels.changed":
    case "invites.changed":
      return exatas(o, ["type", "serverId"]) && uuid(o.serverId) ? { type: o.type, serverId: o.serverId } : null;
    case "servers.changed":
    case "friends.changed":
    case "auth.ok":
    case "unsubscribe.ok":
      return exatas(o, ["type"]) ? { type: o.type } : null;
    case "subscribe.ok":
    case "subscription.ended":
      return exatas(o, ["type", "serverId", "channelId"]) && alvo
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string }
        : null;
    case "subscribe.error":
      return exatas(o, ["type", "serverId", "channelId", "error"]) && alvo && o.error === "not-found"
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string, error: "not-found" }
        : null;
    case "chat.new":
      return exatas(o, ["type", "serverId", "channelId", "from"]) && (o.serverId === null || uuid(o.serverId)) && uuid(o.channelId) && uuid(o.from)
        ? { type: o.type, serverId: o.serverId, channelId: o.channelId, from: o.from }
        : null;
    case "chat.mention":
      return exatas(o, ["type", "serverId", "channelId", "from"]) && alvo && uuid(o.from)
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string, from: o.from }
        : null;
    case "call.message":
      return exatas(o, ["type", "serverId", "channelId"]) && alvo
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string }
        : null;
    case "message.created":
      return exatas(o, ["type", "serverId", "channelId", "messageId"]) && alvo && uuid(o.messageId)
        ? {
            type: o.type,
            serverId: o.serverId as string,
            channelId: o.channelId as string,
            messageId: o.messageId,
          }
        : null;
    case "calls.state": {
      if (!exatas(o, ["type", "serverId", "calls"]) || !uuid(o.serverId) || !Array.isArray(o.calls)) return null;
      const calls = o.calls.map((c: unknown) => {
        const chamada = c as Record<string, unknown>;
        return typeof c === "object" && c !== null && exatas(chamada, ["channelId", "participants"]) && uuid(chamada.channelId) && ids(chamada.participants)
          ? { channelId: chamada.channelId, participants: chamada.participants }
          : null;
      });
      return calls.every((c) => c !== null) ? { type: o.type, serverId: o.serverId, calls } : null;
    }
    case "call.info": {
      if (!exatas(o, ["type", "serverId", "calls"]) || !uuid(o.serverId) || !Array.isArray(o.calls)) return null;
      const calls = o.calls.map((c: unknown) => {
        const chamada = c as Record<string, unknown>;
        return typeof c === "object" && c !== null && exatas(chamada, ["channelId", "elapsed", "status"]) && uuid(chamada.channelId) &&
          Number.isSafeInteger(chamada.elapsed) && (chamada.elapsed as number) >= 0 && statusDaChamadaValido(chamada.status)
          ? { channelId: chamada.channelId, elapsed: chamada.elapsed as number, status: chamada.status }
          : null;
      });
      return calls.every((c) => c !== null) ? { type: o.type, serverId: o.serverId, calls } : null;
    }
    case "call.joined":
      return exatas(o, ["type", "serverId", "channelId", "participants"]) && alvo && ids(o.participants)
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string, participants: o.participants }
        : null;
    case "call.error":
      return exatas(o, ["type", "serverId", "channelId", "error"]) && alvo && (o.error === "not-found" || o.error === "full")
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string, error: o.error }
        : null;
    case "call.moved":
      return exatas(o, ["type", "serverId", "channelId"]) && alvo
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string }
        : null;
    case "call.left":
      return exatas(o, ["type", "reason"]) && (o.reason === "requested" || o.reason === "elsewhere" || o.reason === "removed")
        ? { type: o.type, reason: o.reason }
        : null;
    case "call.signal": {
      const description = lerDescricaoSessao(o.description);
      return exatas(o, ["type", "from", "description"]) && uuid(o.from) && description
        ? { type: o.type, from: o.from, description }
        : null;
    }
    case "call.together": {
      const comDono = Object.hasOwn(o, "owner");
      return exatas(o, ["type", "from", "media", "playing", "position", ...(comDono ? ["owner"] : [])]) &&
        uuid(o.from) &&
        (!comDono || uuid(o.owner)) &&
        (o.media === null || midiaJuntosValida(o.media)) &&
        typeof o.playing === "boolean" &&
        posicaoJuntosValida(o.position)
        ? { type: o.type, from: o.from, media: o.media, playing: o.playing, position: o.position, ...(comDono ? { owner: o.owner as string } : {}) }
        : null;
    }
    case "call.sound":
      return exatas(o, ["type", "serverId", "channelId", "soundId", "userId"]) && alvo && uuid(o.soundId) && uuid(o.userId)
        ? { type: o.type, serverId: o.serverId as string, channelId: o.channelId as string, soundId: o.soundId, userId: o.userId }
        : null;
    case "call.status":
      return exatas(o, ["type", "from", "muted", "deafened"]) && uuid(o.from) && typeof o.muted === "boolean" && typeof o.deafened === "boolean"
        ? { type: o.type, from: o.from, muted: o.muted, deafened: o.deafened }
        : null;
    case "call.watching":
      return exatas(o, ["type", "from", "ids"]) && uuid(o.from) && idsAssistidos(o.ids) ? { type: o.type, from: o.from, ids: o.ids } : null;
    case "call.chat":
      return exatas(o, ["type", "from", "text", "sentAt"]) &&
        uuid(o.from) &&
        typeof o.text === "string" &&
        problemaNoTextoDaMensagem(o.text) === null &&
        typeof o.sentAt === "string" &&
        !Number.isNaN(Date.parse(o.sentAt))
        ? { type: o.type, from: o.from, text: o.text, sentAt: o.sentAt }
        : null;
    default:
      return null;
  }
}

const mesmo = (a: Alvo | null, b: Alvo | null) =>
  a === b || (a !== null && b !== null && a.serverId === b.serverId && a.channelId === b.channelId);

export class ClienteTempoReal {
  readonly #porta: PortaTempoReal;
  #estado: EstadoTempoReal = DESLIGADO;
  #socket: SocketTempoReal | null = null;
  #geracao = 0;
  #autenticado = false;
  #presenca: Presenca = "online";
  #publicada: Presenca = "online";

  definirPresenca(estado: Presenca): void {
    this.#presenca = estado;
    this.#bombear();
  }
  // Canal pedido pela tela, canal confirmado pelo servidor e comando sem resposta.
  #desejado: Alvo | null = null;
  #atual: Alvo | null = null;
  #emVoo: { alvo: Alvo | null } | null = null;
  #prazo: unknown = null;
  #espera: unknown = null;
  #enviados: number[] = [];
  // Comandos da chamada esperando folga no limite, em ordem.
  #fila: string[] = [];
  #esperaFila: unknown = null;
  // Reconexão: a única espera agendada, quedas seguidas e desde quando a
  // conexão atual está autenticada com o canal desejado confirmado.
  #religar: unknown = null;
  #falhas = 0;
  #estavelDesde: number | null = null;

  constructor(porta: PortaTempoReal) {
    this.#porta = porta;
  }

  readonly estado = (): EstadoTempoReal => this.#estado;

  // true: há conexão em andamento; a confirmação (ou indisponivel) virá.
  get disponivel(): boolean {
    return this.#estado.fase === "conectando" || this.#estado.fase === "ligado";
  }

  // Liga uma vez por sessão. Foco, retomada e StrictMode não abrem outra.
  ligar(): void {
    if (this.#estado.fase === "desligado") this.#conectar();
  }

  // 1.8: token renovado. Na conexão já autenticada, estende o prazo dela sem
  // reconectar; numa conexão nova, o auth normal já usa o token novo.
  renovar(token: string): void {
    if (!this.#autenticado || this.#socket === null) return;
    // Conta no limite de comandos do servidor como os outros.
    this.#registrarEnvio();
    this.#socket.send(JSON.stringify({ type: "auth.renew", token }));
  }

  // 2.1: comando de chamada. Sem folga no limite, espera na fila: descartar um
  // sinal deixava a câmera ou a Live travada. false: sem conexão autenticada
  // ou fila cheia; nada será enviado.
  enviarChamada(
    comando: Extract<
      ComandoWs,
      { type: "calls.get" | "call.join" | "call.leave" | "call.signal" | "call.chat" | "call.chat.enable" | "call.sound.enable" | "call.sound" | "call.together" | "call.watching" | "call.move" | "call.status" | "call.topic" | "call.info.enable" }
    >,
  ): boolean {
    if (!this.#autenticado || this.#socket === null || this.#fila.length >= FILA_CHAMADA_MAXIMA) return false;
    this.#fila.push(JSON.stringify(comando));
    this.#esvaziarFila();
    return true;
  }

  #esvaziarFila(): void {
    if (this.#esperaFila !== null) return;
    const agora = this.#porta.relogio.agora();
    this.#enviados = this.#enviados.filter((t) => agora - t < JANELA_COMANDOS_MS);
    // Deixa 2 de folga para a inscrição do canal aberto.
    while (this.#fila.length > 0 && this.#enviados.length < LIMITE_COMANDOS - 2) {
      this.#registrarEnvio();
      this.#socket?.send(this.#fila.shift() as string);
    }
    if (this.#fila.length === 0) return;
    this.#esperaFila = this.#porta.relogio.agendar(() => {
      this.#esperaFila = null;
      this.#esvaziarFila();
    }, Math.max(0, (this.#enviados[0] ?? agora) + JANELA_COMANDOS_MS - agora));
  }

  // Botão "Reconectar": cancela a espera e tenta agora. Com uma tentativa já
  // em andamento, não abre outra.
  reconectar(): void {
    const fase = this.#estado.fase;
    if ((fase === "pausado" || fase === "reconectando") && this.#socket === null) this.#conectar();
  }

  // Fim da sessão: fecha tudo e esquece o canal.
  desligar(): void {
    this.#presenca = "online";
    this.#desejado = null;
    this.#falhas = 0;
    this.#parar();
    this.#mudar(DESLIGADO);
    this.#porta.indisponivel();
  }

  // Canal da conversa aberta (null: nenhum).
  // Retorna true somente se a conversa precisa esperar uma confirmação.
  inscrever(alvo: Alvo | null): boolean {
    this.#desejado = alvo === null ? null : { serverId: alvo.serverId, channelId: alvo.channelId };
    this.#bombear();
    // Se a troca ficou retida pelo limite e voltamos ao canal já confirmado,
    // nenhum comando será enviado. O histórico pode ser lido imediatamente.
    return this.disponivel && (this.#emVoo !== null || !mesmo(this.#desejado, this.#atual));
  }

  #conectar(): void {
    const antes = this.#estado;
    this.#parar();
    const geracao = this.#geracao;
    let socket: SocketTempoReal;
    try {
      socket = this.#porta.abrirSocket(this.#porta.url);
    } catch {
      this.#cair("rede");
      return;
    }
    this.#socket = socket;
    this.#mudar(
      antes.fase === "reconectando" || antes.fase === "pausado"
        ? { fase: "reconectando", motivo: antes.motivo }
        : { fase: "conectando" },
    );
    this.#armarPrazo(geracao);
    const vale = () => geracao === this.#geracao;
    socket.onopen = () => {
      if (!vale()) return;
      this.#registrarEnvio();
      if (!this.#porta.autenticar((texto) => socket.send(texto))) this.desligar();
    };
    socket.onmessage = (evento) => {
      if (vale()) this.#receber(lerEventoWs(evento.data));
    };
    socket.onerror = () => {}; // o close vem logo depois e decide
    socket.onclose = (evento) => {
      // O socket fica em #socket para #parar soltar os handlers.
      if (!vale()) return;
      if (evento.code === WS_FECHAMENTO.AUTENTICACAO_RECUSADA || evento.code === WS_FECHAMENTO.SESSAO_ENCERRADA) {
        this.desligar();
        this.#porta.sessaoRecusada();
        return;
      }
      const limite: number[] = [
        WS_FECHAMENTO.MUITOS_COMANDOS,
        WS_FECHAMENTO.MUITAS_CONEXOES,
        WS_FECHAMENTO.CLIENTE_LENTO,
      ];
      // 1002 e 1007 são erros de protocolo e conteúdo inválido do WebSocket.
      const protocolo: number[] = [1002, 1007, WS_FECHAMENTO.PROTOCOLO, WS_FECHAMENTO.FORMATO, WS_FECHAMENTO.GRANDE_DEMAIS];
      if (limite.includes(evento.code)) this.#pausar("limite");
      else if (protocolo.includes(evento.code)) this.#pausar("invalido");
      else
        this.#cair(
          evento.code === WS_FECHAMENTO.SERVIDOR_SAINDO || evento.code === WS_FECHAMENTO.AUTENTICACAO_DEMOROU
            ? "servidor"
            : "rede",
        );
    };
  }

  // Queda passageira: agenda a próxima tentativa ou, esgotadas, pausa.
  #cair(motivo: MotivoPausa): void {
    const estavel = this.#estavelDesde;
    if (estavel !== null && this.#porta.relogio.agora() - estavel >= ESTAVEL_MS) this.#falhas = 0;
    this.#parar();
    this.#falhas++;
    if (this.#falhas > ESPERAS_RECONEXAO_MS.length) {
      this.#mudar({ fase: "pausado", motivo });
      this.#porta.indisponivel();
      return;
    }
    const geracao = this.#geracao;
    this.#religar = this.#porta.relogio.agendar(
      () => {
        if (geracao !== this.#geracao) return;
        this.#religar = null;
        this.#conectar();
      },
      esperaReconexao(this.#falhas, (this.#porta.aleatorio ?? Math.random)()),
    );
    this.#mudar({ fase: "reconectando", motivo });
    this.#porta.indisponivel();
  }

  #receber(evento: EventoWs | null): void {
    if (evento === null) {
      this.#pausar("invalido");
      return;
    }
    if (!this.#autenticado) {
      if (evento.type !== "auth.ok") {
        this.#pausar("invalido");
        return;
      }
      this.#autenticado = true;
      this.#desarmarPrazo();
      // Pede os avisos de mensagem nova (chat.new) e do chat da chamada.
      // Conta no limite de comandos do servidor como os outros.
      if (this.#porta.chatNovo && this.#socket !== null) {
        this.#registrarEnvio();
        this.#socket.send(JSON.stringify({ type: "notices.enable" }));
      }
      if (this.#porta.marcado && this.#socket !== null) {
        this.#registrarEnvio();
        this.#socket.send(JSON.stringify({ type: "mentions.enable" }));
      }
      this.#mudar({ fase: "ligado" });
      this.#porta.sincronizarAmigos();
      this.#porta.sincronizarDireta?.();
      this.#porta.sincronizarConvitesDiretos?.();
      // Avisos perdidos durante a queda: relê as listas abertas.
      this.#porta.sincronizarServidores?.();
      this.#porta.sincronizarCanais?.();
      this.#porta.sincronizarConvites?.();
      this.#porta.chamada?.({ type: "reconectou" });
      this.#bombear();
      return;
    }
    switch (evento.type) {
      case "calls.state":
      case "call.joined":
      case "call.error":
      case "call.left":
      case "call.signal":
      case "call.chat":
      case "call.together":
      case "call.watching":
      case "call.status":
      case "call.sound":
      case "call.info":
      case "call.moved":
        this.#porta.chamada?.(evento);
        return;
      case "call.message":
        this.#porta.novidadeDaChamada?.({ serverId: evento.serverId, channelId: evento.channelId });
        return;
      case "chat.mention":
        this.#porta.marcado?.(evento);
        return;
      case "chat.new":
        this.#porta.chatNovo?.(evento);
        return;
      case "servers.changed":
        this.#porta.sincronizarServidores?.();
        return;
      case "channels.changed":
        this.#porta.sincronizarCanais?.(evento.serverId);
        return;
      case "invites.changed":
        this.#porta.sincronizarConvites?.(evento.serverId);
        return;
      case "direct.invites.changed":
        this.#porta.sincronizarConvitesDiretos?.(evento.channelId);
        return;
      case "direct.changed":
        this.#porta.sincronizarDireta?.(evento.channelId);
        return;
      case "friends.changed":
        this.#porta.sincronizarAmigos();
        return;
      case "auth.ok":
        this.#pausar("invalido");
        return;
      case "subscribe.ok":
      case "subscribe.error": {
        const alvo = { serverId: evento.serverId, channelId: evento.channelId };
        // O servidor responde em ordem: tem de ser o comando em voo.
        if (this.#emVoo === null || this.#emVoo.alvo === null || !mesmo(this.#emVoo.alvo, alvo)) {
          this.#pausar("invalido");
          return;
        }
        this.#emVoo = null;
        this.#desarmarPrazo();
        if (evento.type === "subscribe.ok") {
          this.#atual = alvo;
          if (mesmo(this.#desejado, alvo)) this.#porta.inscrito(alvo);
        } else {
          this.#atual = null;
          if (mesmo(this.#desejado, alvo)) {
            this.#desejado = null; // não tenta de novo o mesmo canal
            this.#porta.semAcesso(alvo);
          }
        }
        this.#bombear();
        return;
      }
      case "unsubscribe.ok":
        if (this.#emVoo === null || this.#emVoo.alvo !== null) {
          this.#pausar("invalido");
          return;
        }
        this.#emVoo = null;
        this.#atual = null;
        this.#desarmarPrazo();
        this.#bombear();
        return;
      case "subscription.ended": {
        const alvo = { serverId: evento.serverId, channelId: evento.channelId };
        if (!mesmo(this.#atual, alvo)) return; // de uma inscrição já trocada
        this.#atual = null;
        if (mesmo(this.#desejado, alvo)) {
          this.#desejado = null;
          this.#porta.semAcesso(alvo);
        }
        this.#bombear();
        return;
      }
      case "message.created": {
        const alvo = { serverId: evento.serverId, channelId: evento.channelId };
        // Só do canal confirmado e ainda desejado; o resto é de antes da troca.
        if (this.#emVoo === null && mesmo(this.#atual, alvo) && mesmo(this.#desejado, alvo)) this.#porta.novidade(alvo);
      }
    }
  }

  // Manda o próximo comando, se não houver um esperando resposta.
  #bombear(): void {
    const socket = this.#socket;
    if (!this.#autenticado || socket === null || this.#emVoo !== null || this.#espera !== null) return;
    const agora = this.#porta.relogio.agora();
    if (this.#presenca === this.#publicada && mesmo(this.#desejado, this.#atual)) {
      // Autenticado e com o canal desejado confirmado: conta a estabilidade.
      this.#estavelDesde ??= agora;
      return;
    }
    // A espera por uma nova confirmação interrompe o período estável.
    if (this.#estavelDesde !== null && agora - this.#estavelDesde >= ESTAVEL_MS) this.#falhas = 0;
    this.#estavelDesde = null;
    this.#enviados = this.#enviados.filter((t) => agora - t < JANELA_COMANDOS_MS);
    if (this.#enviados.length >= LIMITE_COMANDOS) {
      const geracao = this.#geracao;
      this.#espera = this.#porta.relogio.agendar(
        () => {
          if (geracao !== this.#geracao) return;
          this.#espera = null;
          this.#bombear();
        },
        Math.max(0, (this.#enviados[0] ?? agora) + JANELA_COMANDOS_MS - agora),
      );
      return;
    }
    if (this.#presenca !== this.#publicada) {
      this.#registrarEnvio();
      this.#publicada = this.#presenca;
      socket.send(JSON.stringify({ type: "presence.set", status: this.#publicada }));
      this.#bombear();
      return;
    }
    const alvo = this.#desejado;
    this.#emVoo = { alvo };
    this.#registrarEnvio();
    this.#armarPrazo(this.#geracao);
    socket.send(
      JSON.stringify(
        alvo === null
          ? { type: "unsubscribe" }
          : { type: "subscribe", serverId: alvo.serverId, channelId: alvo.channelId },
      ),
    );
  }

  #registrarEnvio(): void {
    this.#enviados.push(this.#porta.relogio.agora());
  }

  #armarPrazo(geracao: number): void {
    this.#desarmarPrazo();
    this.#prazo = this.#porta.relogio.agendar(() => {
      if (geracao !== this.#geracao) return;
      this.#prazo = null;
      this.#cair("prazo");
    }, PRAZO_TEMPO_REAL_MS);
  }

  #desarmarPrazo(): void {
    if (this.#prazo !== null) this.#porta.relogio.cancelar(this.#prazo);
    this.#prazo = null;
  }

  // Interrompe a conexão atual sem religar sozinho. A conversa passa a depender do HTTP.
  #pausar(motivo: MotivoPausa): void {
    this.#parar();
    this.#mudar({ fase: "pausado", motivo });
    this.#porta.indisponivel();
  }

  // Fecha socket, temporizadores e inscrição. O canal desejado fica para reconectar.
  #parar(): void {
    this.#geracao++;
    this.#desarmarPrazo();
    if (this.#espera !== null) this.#porta.relogio.cancelar(this.#espera);
    this.#espera = null;
    if (this.#esperaFila !== null) this.#porta.relogio.cancelar(this.#esperaFila);
    this.#esperaFila = null;
    this.#fila = [];
    if (this.#religar !== null) this.#porta.relogio.cancelar(this.#religar);
    this.#religar = null;
    this.#estavelDesde = null;
    const socket = this.#socket;
    this.#socket = null;
    if (socket !== null) {
      socket.onopen = socket.onmessage = socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close(1000);
      } catch {
        // já fechado
      }
    }
    this.#publicada = "online";
    this.#autenticado = false;
    this.#atual = null;
    this.#emVoo = null;
  }

  #mudar(estado: EstadoTempoReal): void {
    this.#estado = estado;
    this.#porta.avisar();
  }
}
