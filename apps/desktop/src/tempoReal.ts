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
//   a conversa segue pelo HTTP. Sem reconexão automática (fica para a 1.3.5).
// - A "geração" muda a cada conexão e desligamento: eventos, fechamentos e
//   temporizadores de uma conexão antiga são ignorados.
import { type EventoWs, FORMATO_UUID, WS_FECHAMENTO, WS_PRAZO_AUTENTICACAO_MS } from "@sapazana/shared";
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
  // O gerenciador da sessão escreve o auth com o token dele. false: não há
  // sessão confirmada agora, nada foi enviado.
  autenticar(enviar: (texto: string) => void): boolean;
  inscrito(alvo: Alvo): void;
  novidade(alvo: Alvo): void;
  semAcesso(alvo: Alvo): void;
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
  // Interrompido: o HTTP continua; só a atualização automática parou.
  | { fase: "pausado"; motivo: MotivoPausa };

// Confirmações e conexão (incluindo o auth.ok).
export const PRAZO_TEMPO_REAL_MS = WS_PRAZO_AUTENTICACAO_MS;
// O servidor fecha acima de 20 em 10 s; a janela local tem folga de 1 s
// para diferenças de horário de chegada.
export const LIMITE_COMANDOS = 20;
export const JANELA_COMANDOS_MS = 11_000;
// Os eventos do servidor têm menos de 200 bytes.
const EVENTO_MAXIMO_BYTES = 512;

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
    case "message.created":
      return exatas(o, ["type", "serverId", "channelId", "messageId"]) && alvo && uuid(o.messageId)
        ? {
            type: o.type,
            serverId: o.serverId as string,
            channelId: o.channelId as string,
            messageId: o.messageId,
          }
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
  // Canal pedido pela tela, canal confirmado pelo servidor e comando sem resposta.
  #desejado: Alvo | null = null;
  #atual: Alvo | null = null;
  #emVoo: { alvo: Alvo | null } | null = null;
  #prazo: unknown = null;
  #espera: unknown = null;
  #enviados: number[] = [];

  constructor(porta: PortaTempoReal) {
    this.#porta = porta;
  }

  readonly estado = (): EstadoTempoReal => this.#estado;

  // true: há conexão em andamento; a confirmação (ou indisponivel) virá.
  get disponivel(): boolean {
    return this.#estado.fase === "conectando" || this.#estado.fase === "ligado";
  }

  // Liga uma vez por sessão. Depois de uma pausa, só reconectar() religa.
  ligar(): void {
    if (this.#estado.fase === "desligado") this.#conectar();
  }

  // Botão "Reconectar": uma tentativa, sem repetição automática.
  reconectar(): void {
    if (this.#estado.fase === "pausado") this.#conectar();
  }

  // Fim da sessão: fecha tudo e esquece o canal.
  desligar(): void {
    this.#desejado = null;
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
    this.#parar();
    const geracao = this.#geracao;
    let socket: SocketTempoReal;
    try {
      socket = this.#porta.abrirSocket(this.#porta.url);
    } catch {
      this.#pausar("rede");
      return;
    }
    this.#socket = socket;
    this.#mudar({ fase: "conectando" });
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
      if (!vale()) return;
      this.#socket = null;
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
      this.#pausar(
        limite.includes(evento.code)
          ? "limite"
          : evento.code === WS_FECHAMENTO.SERVIDOR_SAINDO || evento.code === WS_FECHAMENTO.AUTENTICACAO_DEMOROU
            ? "servidor"
            : evento.code === WS_FECHAMENTO.PROTOCOLO
              ? "invalido"
              : "rede",
      );
    };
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
      this.#mudar({ fase: "ligado" });
      this.#bombear();
      return;
    }
    switch (evento.type) {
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
    if (mesmo(this.#desejado, this.#atual)) return;
    const agora = this.#porta.relogio.agora();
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
      this.#pausar("prazo");
    }, PRAZO_TEMPO_REAL_MS);
  }

  #desarmarPrazo(): void {
    if (this.#prazo !== null) this.#porta.relogio.cancelar(this.#prazo);
    this.#prazo = null;
  }

  // Interrompe a conexão atual. A conversa passa a depender do HTTP.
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
    this.#autenticado = false;
    this.#atual = null;
    this.#emVoo = null;
  }

  #mudar(estado: EstadoTempoReal): void {
    this.#estado = estado;
    this.#porta.avisar();
  }
}
