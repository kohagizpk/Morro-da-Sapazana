// Amigos e solicitações (1.4.2), só na memória.
//
// - Não vê o token: o gerenciador da sessão entrega as chamadas, que usam o
//   token dele, tratam 401 e devolvem null quando a sessão acabou ou mudou.
// - Lê as duas listas juntas ao abrir Amigos, ao receber um aviso e depois de
//   cada ação confirmada. Sem consultas periódicas. Uma leitura nova cancela a
//   anterior; respostas antigas (inclusive de antes de uma ação) são ignoradas.
// - Nunca repete um POST sozinho. Sem resposta confiável, envios e ações ficam
//   travados até uma leitura iniciada depois disso dar certo ("conferir").
// - Uma ação por solicitação de cada vez e um envio por vez. O 429 do envio vale
//   só para a conta que o recebeu e não trava aceitar, recusar ou cancelar.
// - Sair, expirar ou trocar de conta apaga tudo (limpar).
import { NOME_MAXIMO, NOME_MINIMO, nomeCanonico, problemaNoNome } from "@sapazana/shared";
import type {
  AcaoAmizade,
  Amizade,
  ResultadoAmigos,
  ResultadoRevogacao,
  ResultadoSolicitacaoCriada,
  ResultadoSolicitacoes,
  SolicitacaoAmizade,
} from "./api";

export interface EstadoAmizades {
  // "carregando" e "falha": ainda sem nenhuma leitura bem-sucedida.
  fase: "vazio" | "carregando" | "falha" | "pronto";
  amigos: Amizade[];
  recebidas: SolicitacaoAmizade[];
  enviadas: SolicitacaoAmizade[];
  // Atualização em curso com as listas na tela.
  lendo: boolean;
  // A última atualização falhou; as listas na tela são as anteriores.
  falhaLeitura: boolean;
  // Solicitações com ação em curso.
  agindo: string[];
  enviando: boolean;
  // Um envio ou ação ficou sem resposta: atualizar antes de tentar de novo.
  conferir: boolean;
}

export type ProblemaArroba = "vazio" | "espaco" | "arroba" | "caracteres" | "tamanho";

export type ResultadoPedirAmizade =
  | { tipo: "enviada"; solicitacao: SolicitacaoAmizade }
  | { tipo: "invalido"; problema: ProblemaArroba }
  | { tipo: "si-mesma" }
  | { tipo: "nao-encontrada" } // 404: @ inexistente
  | { tipo: "conflito" } // 409
  | { tipo: "cota" } // 403
  | { tipo: "limite"; ate: number | null } // 429
  | { tipo: "recusado" } // 400, 413, 415
  | { tipo: "incerto" }
  | { tipo: "conferir" }
  | { tipo: "ocupado" }
  | { tipo: "indisponivel" } // nada saiu do aplicativo
  | { tipo: "encerrada" };

export type ResultadoAcaoAmizade =
  | { tipo: "feito" }
  | { tipo: "resolvida" } // 404: já aceita, recusada, cancelada ou de outra pessoa
  | { tipo: "limite" }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "conferir" }
  | { tipo: "ocupado" }
  | { tipo: "indisponivel" }
  | { tipo: "encerrada" };

export interface PortaAmizades {
  listarAmigos(sinal: AbortSignal): Promise<ResultadoAmigos | null>;
  listarSolicitacoes(sinal: AbortSignal): Promise<ResultadoSolicitacoes | null>;
  enviar(username: string): Promise<ResultadoSolicitacaoCriada | null>;
  responder(requestId: string, acao: AcaoAmizade): Promise<ResultadoRevogacao | null>;
  // Conta da sessão confirmada (o @ atual).
  conta(): { id: string; username: string } | null;
  agora(): number;
  avisar(): void;
}

// Aceita "bia_teste" e "@bia_teste": tira os espaços externos e no máximo um @
// inicial. A regra do nome (ASCII antes das minúsculas) é a do login.
export function lerArroba(digitado: string): { username: string } | { problema: ProblemaArroba } {
  let nome = digitado.trim();
  if (nome.startsWith("@")) {
    nome = nome.slice(1);
    if (nome !== nome.trimStart()) return { problema: "espaco" };
  }
  const problema = problemaNoNome(nome);
  const username = problema === null ? nomeCanonico(nome) : null;
  return username === null ? { problema: problema ?? "caracteres" } : { username };
}

export function textoDoProblemaArroba(problema: ProblemaArroba): string {
  switch (problema) {
    case "vazio":
      return "Digite o nome de usuário.";
    case "espaco":
      return "Não deixe espaço depois do @.";
    case "arroba":
      return "Use no máximo um @, no início.";
    case "caracteres":
      return "Use só letras sem acento, números e _.";
    case "tamanho":
      return `O nome de usuário tem de ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres.`;
  }
}

// Texto em português para cada resultado do envio (null: sem aviso de erro).
export function textoDoPedido(resultado: ResultadoPedirAmizade): string | null {
  switch (resultado.tipo) {
    case "enviada":
      return null;
    case "invalido":
      return textoDoProblemaArroba(resultado.problema);
    case "si-mesma":
      return "Esse @ é o da sua própria conta.";
    case "nao-encontrada":
      return "Nenhuma conta com esse @. Confira o nome exato.";
    case "conflito":
      return "Já existe uma solicitação pendente entre vocês ou vocês já são amigos.";
    case "cota":
      return "Você tem 100 solicitações enviadas aguardando resposta. Cancele alguma antes de enviar outra.";
    case "limite":
      return resultado.ate === null ? "Muitas solicitações em pouco tempo. Tente mais tarde." : null;
    case "recusado":
      return "O servidor não aceitou esse nome. Confira o @.";
    case "incerto":
      return "Não foi possível confirmar o envio. Confira o resultado antes de tentar de novo.";
    case "conferir":
      return "Aguarde a confirmação da última operação.";
    case "ocupado":
      return null;
    case "indisponivel":
      return "Não foi possível enviar agora. Nada foi enviado. Tente de novo em instantes.";
    case "encerrada":
      return null;
  }
}

export function textoDaAcao(resultado: ResultadoAcaoAmizade): string | null {
  switch (resultado.tipo) {
    case "resolvida":
      return "Essa solicitação não está mais disponível.";
    case "limite":
      return "Muitas tentativas em pouco tempo. Tente mais tarde.";
    case "recusado":
      return "O servidor recusou a operação. Confira o pedido e tente de novo.";
    case "incerto":
      return "Não foi possível confirmar a operação. Confira o resultado antes de tentar de novo.";
    case "conferir":
      return "Aguarde a confirmação da última operação.";
    case "indisponivel":
      return "Não foi possível falar com o servidor agora. Nada foi alterado.";
    default:
      return null;
  }
}

const VAZIO: EstadoAmizades = {
  fase: "vazio",
  amigos: [],
  recebidas: [],
  enviadas: [],
  lendo: false,
  falhaLeitura: false,
  agindo: [],
  enviando: false,
  conferir: false,
};
const SEM_CONEXAO = { ok: false, falha: { tipo: "sem-conexao" } } as const;

export class GerenciadorAmizades {
  readonly #porta: PortaAmizades;
  #estado: EstadoAmizades = VAZIO;
  #aberta = false;
  #pendente = false;
  #espera: ReturnType<typeof setTimeout> | null = null;
  #leitura: AbortController | null = null;
  // Muda a cada leitura, ação confirmada e operação incerta: leituras antigas são ignoradas.
  #versao = 0;
  // Muda ao sair ou trocar de conta: respostas dessa época são ignoradas.
  #geracao = 0;
  readonly #agindo = new Set<string>();
  #enviando = false;
  // Fim do 429 de envio por conta (ms do relógio local).
  readonly #bloqueios = new Map<string, number>();

  constructor(porta: PortaAmizades) {
    this.#porta = porta;
  }

  // Para o React (useSyncExternalStore).
  readonly estado = (): EstadoAmizades => this.#estado;
  readonly bloqueio = (): number | null => {
    const conta = this.#porta.conta();
    return conta === null ? null : (this.#bloqueios.get(conta.id) ?? null);
  };

  // Abrir Amigos: lê, a não ser que uma leitura já esteja em curso (StrictMode).
  abrir(): void {
    this.#aberta = true;
    if (this.#leitura === null) this.atualizar();
  }

  fechar(): void {
    this.#aberta = false;
    this.#cancelarLeitura();
  }

  // Agrupa rajadas. Se o aviso chegou durante um GET, relê ao terminar.
  novidade(): void {
    if (!this.#aberta) return;
    this.#pendente = true;
    if (this.#leitura || this.#espera !== null) return;
    this.#espera = setTimeout(() => {
      this.#espera = null;
      void this.#ler();
    }, 100);
  }

  // Nova tentativa explícita em caso de falha.
  atualizar(): void {
    void this.#ler();
  }

  // Sair, expirar ou trocar de conta: apaga listas, travas e leituras.
  limpar(): void {
    this.#geracao++;
    this.fechar();
    this.#agindo.clear();
    this.#enviando = false;
    this.#estado = VAZIO;
  }

  async enviar(digitado: string): Promise<ResultadoPedirAmizade> {
    const lido = lerArroba(digitado);
    if ("problema" in lido) return { tipo: "invalido", problema: lido.problema };
    const conta = this.#porta.conta();
    if (conta === null) return { tipo: "indisponivel" };
    if (lido.username === conta.username) return { tipo: "si-mesma" };
    if (this.#enviando) return { tipo: "ocupado" };
    if (this.#estado.conferir) return { tipo: "conferir" };
    const ate = this.bloqueio();
    if (ate !== null && ate > this.#porta.agora()) return { tipo: "limite", ate };

    const geracao = this.#geracao;
    this.#enviando = true;
    this.#mudar({});
    const resultado = await this.#porta.enviar(lido.username).catch((): ResultadoSolicitacaoCriada => SEM_CONEXAO);
    if (geracao !== this.#geracao) return { tipo: "encerrada" };
    this.#enviando = false;
    if (resultado === null) {
      this.#mudar({});
      return { tipo: "indisponivel" };
    }
    if (resultado.ok) {
      const { solicitacao } = resultado;
      const enviadas = this.#estado.enviadas.some((s) => s.id === solicitacao.id)
        ? this.#estado.enviadas
        : [...this.#estado.enviadas, solicitacao];
      this.#mudar({ enviadas });
      // Leituras de antes do envio são descartadas e as listas, relidas.
      void this.#ler();
      return { tipo: "enviada", solicitacao };
    }
    switch (resultado.falha.tipo) {
      case "nao-encontrado":
        this.#mudar({});
        return { tipo: "nao-encontrada" };
      case "conflito":
        void this.#ler();
        return { tipo: "conflito" };
      case "cota":
        this.#mudar({});
        return { tipo: "cota" };
      case "limite": {
        const segundos = resultado.falha.segundos;
        const fim = segundos === null ? null : this.#porta.agora() + segundos * 1000;
        if (fim !== null) this.#bloqueios.set(conta.id, fim);
        this.#mudar({});
        return { tipo: "limite", ate: fim };
      }
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        this.#mudar({});
        return { tipo: "recusado" };
      default:
        this.#marcarIncerto();
        return { tipo: "incerto" };
    }
  }

  // Aceitar ou recusar (recebidas) e cancelar (enviadas), pelo id da solicitação.
  async responder(requestId: string, acao: AcaoAmizade): Promise<ResultadoAcaoAmizade> {
    if (this.#agindo.has(requestId)) return { tipo: "ocupado" };
    if (this.#estado.conferir) return { tipo: "conferir" };
    const geracao = this.#geracao;
    this.#agindo.add(requestId);
    this.#mudar({});
    const resultado = await this.#porta.responder(requestId, acao).catch((): ResultadoRevogacao => SEM_CONEXAO);
    if (geracao !== this.#geracao) return { tipo: "encerrada" };
    this.#agindo.delete(requestId);
    if (resultado === null) {
      this.#mudar({});
      return { tipo: "indisponivel" };
    }
    if (resultado.ok || resultado.falha.tipo === "nao-encontrado") {
      // Feito agora ou já resolvido antes: some da lista e as listas são relidas.
      const fora = (s: SolicitacaoAmizade) => s.id !== requestId;
      this.#mudar({ recebidas: this.#estado.recebidas.filter(fora), enviadas: this.#estado.enviadas.filter(fora) });
      void this.#ler();
      return { tipo: resultado.ok ? "feito" : "resolvida" };
    }
    switch (resultado.falha.tipo) {
      case "limite":
        this.#mudar({});
        return { tipo: "limite" };
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        this.#mudar({});
        return { tipo: "recusado" };
      default:
        this.#marcarIncerto();
        return { tipo: "incerto" };
    }
  }

  // Uma leitura das duas listas. Só troca as listas se as duas vierem certas.
  async #ler(): Promise<void> {
    this.#cancelarLeitura();
    const versao = this.#versao;
    const controlador = new AbortController();
    this.#leitura = controlador;
    const pronto = this.#estado.fase === "pronto";
    this.#mudar(pronto ? { lendo: true, falhaLeitura: false } : { fase: "carregando", lendo: true });

    const [amigos, pendentes] = await Promise.all([
      this.#porta.listarAmigos(controlador.signal).catch((): ResultadoAmigos => SEM_CONEXAO),
      this.#porta.listarSolicitacoes(controlador.signal).catch((): ResultadoSolicitacoes => SEM_CONEXAO),
    ]);
    if (versao !== this.#versao || controlador.signal.aborted) return;
    this.#leitura = null;
    if (this.#pendente) this.novidade();
    const conta = this.#porta.conta();
    const listas = amigos?.ok && pendentes?.ok && conta !== null ? coerentes(amigos.amigos, pendentes.solicitacoes, conta.id) : null;
    if (listas === null) {
      this.#mudar(this.#estado.fase === "pronto" ? { lendo: false, falhaLeitura: true } : { fase: "falha", lendo: false });
      return;
    }
    this.#mudar({ fase: "pronto", ...listas, lendo: false, falhaLeitura: false, conferir: false });
  }

  // Sem resposta confiável: leituras em curso começaram antes e não servem de conferência.
  #marcarIncerto(): void {
    this.#cancelarLeitura();
    this.#mudar({ lendo: false, conferir: true });
    this.novidade();
  }

  #cancelarLeitura(): void {
    this.#pendente = false;
    if (this.#espera !== null) clearTimeout(this.#espera);
    this.#espera = null;
    this.#versao++;
    this.#leitura?.abort();
    this.#leitura = null;
  }

  #mudar(parte: Partial<EstadoAmizades>): void {
    this.#estado = { ...this.#estado, ...parte, agindo: [...this.#agindo], enviando: this.#enviando };
    this.#porta.avisar();
  }
}

// Recusa listas com a própria conta; tira das pendentes um pedido que já aparece
// como amizade (aceito entre as duas leituras).
export function coerentes(
  amigos: Amizade[],
  pendentes: { incoming: SolicitacaoAmizade[]; outgoing: SolicitacaoAmizade[] },
  idDaConta: string,
): { amigos: Amizade[]; recebidas: SolicitacaoAmizade[]; enviadas: SolicitacaoAmizade[] } | null {
  const todas = [...amigos, ...pendentes.incoming, ...pendentes.outgoing];
  if (todas.some((item) => item.user.id === idDaConta)) return null;
  const aceitas = new Set(amigos.map((a) => a.id));
  const pendente = (s: SolicitacaoAmizade) => !aceitas.has(s.id);
  return { amigos, recebidas: pendentes.incoming.filter(pendente), enviadas: pendentes.outgoing.filter(pendente) };
}
